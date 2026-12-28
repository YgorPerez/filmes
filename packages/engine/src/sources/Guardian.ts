import { DatabaseSync } from 'node:sqlite'
import { existsSync } from 'node:fs'
import { Clock, Context, Effect, Layer, Redacted, Result } from 'effect'
import { decodeHTML } from 'entities'
import { sleepWithoutHolding } from '../data/transfer.ts'
import { Environment } from '../runtime/EngineError.ts'
import type { Run } from '../runtime/Run.ts'
import { field, jsonText, list } from './json.ts'
import { getJson, Transport } from './Source.ts'
import { failureKind, SourceFailure } from './failure.ts'

// The Guardian's Open Platform (#3850): the articles of its film section that may be about a film. `film-news.ts` says
// which are. The key is FILMES_GUARDIAN_CHAVE, sent in a header so that no address carries it.
//
//     <tconst>   GET /search?section=film&q=("<title>" OR ...) AND ("<director>" OR ...)
//
// Its terms (theguardian.com/open-platform/terms-and-conditions) rule what is here and not in the other sources:
//
// - Nothing of it is kept for more than 24 hours, shown or not. So it stays out of `SourceCache`, which counts by the
//   day and never deletes: the headlines a page shows have tables of their own in the same file, for `KEPT_MS`, and
//   the process deletes what expired every hour. The text of an article is read to match it and never kept.
// - 1 request a second and 500 a day. Every request, a retry included, takes its turn in the same file, so two
//   processes on it (a deploy, the admin worker) share one count. The day is the last 24 hours.
// - The headline, the byline and the link go out as they came, unedited and in English.
// - Its pictures are licensed only as the thumbnails the API gives (#4537). Only the address of one goes out: whoever
//   reads the page asks the Guardian for it, and none is ever on this server.

export const GUARDIAN_NAME = 'The Guardian'

const API = 'https://content.guardianapis.com/search'
const PROFILE = { folder: 'guardian', id: 'guardian', notFound: null }

const HOUR_MS = 3_600_000
const DAY_MS = 24 * HOUR_MS
/** With the hourly sweep, nothing reaches 24 hours. */
const KEPT_MS = 22 * HOUR_MS

const REQUESTS_A_DAY = 500
/** Over a second, so that two never leave within one. */
const BETWEEN_MS = 1_100
/** The longest a request waits for its turn before it gives up. */
const LONGEST_TURN_MS = 5_000
/** The longest the section waits for the Guardian, retries included: less
 * than the phone waits for a page's read (`page-read.ts`). */
const LONGEST_ASK = '8 seconds'

/** An article as the search answers it; the text is only for matching. */
export interface GuardianArticle {
  readonly headline: string
  readonly byline: string | null
  /** `YYYY-MM-DD`. */
  readonly date: string
  readonly url: string
  /** The address of its thumbnail, on the Guardian's own server. */
  readonly photo: string | null
  readonly summary: string
  readonly text: string
  /** The films and other works it is filed under, by name. */
  readonly works: readonly string[]
}

/** What a page shows of an article. */
export type GuardianHeadline = Pick<
  GuardianArticle,
  'headline' | 'byline' | 'date' | 'url' | 'photo'
>

interface GuardianSearch {
  readonly titles: readonly string[]
  readonly directors: readonly string[]
  /** `YYYY-MM-DD`: none from before it. */
  readonly from: string
}

/** The words of a field the API gives as HTML. */
const plain = (html: unknown) =>
  decodeHTML(jsonText(html).replace(/<[^>]*>/g, '')).trim()

/** `address` when it is the Guardian's image server: no page may be sent to
 * another. */
const photoAt = (address: string) =>
  /^https:\/\/(?:[a-z0-9-]+\.)?guim\.co\.uk\//.test(address) ? address : null

const articleOf = (result: unknown): GuardianArticle | undefined => {
  const fields = field(result, 'fields')
  const headline = plain(field(fields, 'headline'))
  const url = jsonText(field(result, 'webUrl'))
  const date = jsonText(field(result, 'webPublicationDate')).slice(0, 10)
  if (!headline || !url.startsWith('https://www.theguardian.com/') || !date)
    return undefined
  return {
    headline,
    byline: plain(field(fields, 'byline')) || null,
    date,
    url,
    photo: photoAt(jsonText(field(fields, 'thumbnail'))),
    summary: plain(field(fields, 'trailText')),
    text: jsonText(field(fields, 'bodyText')),
    works: list(field(result, 'tags'))
      .filter((tag) => field(tag, 'keywordType') === 'work-of-art-or-product')
      .map((tag) => jsonText(field(tag, 'webTitle'))),
  }
}

/** The names as phrases. Any mark but an apostrophe or a hyphen may be syntax:
 * the API refuses a phrase with a colon. */
const anyOf = (names: readonly string[]) =>
  `(${names
    .map((name) => name.replace(/[^\p{L}\p{M}\p{N}'’-]+/gu, ' ').trim())
    .map((name) => `"${name}"`)
    .join(' OR ')})`

const addressOf = ({ titles, directors, from }: GuardianSearch) =>
  `${API}?${new URLSearchParams({
    section: 'film',
    q: `${anyOf(titles)} AND ${anyOf(directors)}`,
    'from-date': from,
    'order-by': 'relevance',
    'page-size': '50',
    'show-fields': 'headline,trailText,bodyText,byline,thumbnail',
    'show-tags': 'keyword',
  })}`

const open = (path: string) => {
  const db = new DatabaseSync(path, { timeout: 5000 })
  try {
    db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA secure_delete = ON;
      CREATE TABLE IF NOT EXISTS guardian_headlines (
        film TEXT PRIMARY KEY,
        at INTEGER NOT NULL,
        headlines TEXT NOT NULL
      ) STRICT, WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS guardian_requests (
        at INTEGER PRIMARY KEY
      ) STRICT;
    `)
  } catch (error) {
    db.close()
    throw error
  }
  return db
}

/** Deletes what expired by `now`. */
const expire = (db: DatabaseSync, now: number) => {
  db.prepare('DELETE FROM guardian_headlines WHERE at <= ?').run(now - KEPT_MS)
  db.prepare('DELETE FROM guardian_requests WHERE at <= ?').run(now - DAY_MS)
}

/** Books the next turn: the milliseconds until it, or null past the limit. */
const book = (db: DatabaseSync, now: number): number | null => {
  const row = db
    .prepare('SELECT count(*) AS n, max(at) AS last FROM guardian_requests')
    .get()
  const last = row?.['last']
  const at = typeof last === 'number' ? Math.max(now, last + BETWEEN_MS) : now
  if (Number(row?.['n']) >= REQUESTS_A_DAY || at - now > LONGEST_TURN_MS)
    return null
  db.prepare('INSERT INTO guardian_requests (at) VALUES (?)').run(at)
  return at - now
}

/** `run` on the file as it is at `now`. */
const withFile = <A>(run: (db: DatabaseSync, now: number) => A) =>
  Effect.gen(function* () {
    const { path, usersPool } = yield* Environment
    const file = yield* path('cache')
    const now = yield* Clock.currentTimeMillis
    return yield* Effect.try({
      try: () => {
        const db = usersPool.take(file, open)
        try {
          return run(db, now)
        } finally {
          // It rolls back what a failure left open.
          usersPool.release(db)
        }
      },
      catch: () => new SourceFailure({ reason: 'cache', transient: false }),
    })
  })

/** `run` as one write, after what expired is gone. */
const writing =
  <A>(run: (db: DatabaseSync, now: number) => A) =>
  (db: DatabaseSync, now: number): A => {
    db.exec('BEGIN IMMEDIATE')
    expire(db, now)
    const done = run(db, now)
    db.exec('COMMIT')
    return done
  }

/** Waits for its turn, then asks. */
const live = (search: GuardianSearch, key: Redacted.Redacted<string>) =>
  Effect.gen(function* () {
    const wait = yield* withFile(writing(book))
    if (wait === null)
      return yield* new SourceFailure({ reason: 'limit', transient: false })
    yield* Effect.sleep(wait)
    return yield* getJson(addressOf(search), { 'api-key': Redacted.value(key) })
  }).pipe(
    Effect.catchTag('EngineError', () =>
      Effect.fail(new SourceFailure({ reason: 'cache', transient: false })),
    ),
  )

export class Guardian extends Context.Service<
  Guardian,
  {
    readonly hasKey: boolean
    /** The headlines kept of a film: none is an answer too; undefined when
     * the Guardian has to be asked. */
    readonly kept: (
      film: string,
    ) => Effect.Effect<readonly GuardianHeadline[] | undefined>
    readonly keep: (
      film: string,
      headlines: readonly GuardianHeadline[],
    ) => Effect.Effect<void>
    /** What it has on `film`; null with no key, past the limit or when it
     * did not answer, which only the log says. */
    readonly search: (
      film: string,
      search: GuardianSearch,
    ) => Effect.Effect<readonly GuardianArticle[] | null, never, Run>
  }
>()('@filmes/engine/sources/Guardian') {
  static readonly layer: Layer.Layer<Guardian, never, Environment | Transport> =
    Layer.effect(
      Guardian,
      Effect.gen(function* () {
        const environment = yield* Environment
        const transport = yield* Transport
        const key = environment.sourceKeys.FILMES_GUARDIAN_CHAVE
        const onFile = <A>(run: (db: DatabaseSync, now: number) => A) =>
          withFile(run).pipe(
            Effect.provideService(Environment, environment),
            Effect.catch(() =>
              Effect.as(
                Effect.logWarning('guardian: the cache file failed'),
                undefined,
              ),
            ),
          )
        return Guardian.of({
          hasKey: key !== undefined,
          kept: (film) =>
            // Every title page reads it: no write, which would wait its turn.
            onFile((db, now) => {
              const row = db
                .prepare(
                  'SELECT headlines FROM guardian_headlines WHERE film = ? AND at > ?',
                )
                .get(film, now - KEPT_MS)
              return row === undefined
                ? undefined
                : (JSON.parse(String(row['headlines'])) as GuardianHeadline[])
            }),
          keep: (film, headlines) =>
            onFile(
              writing((db, now) => {
                db.prepare(
                  'INSERT OR REPLACE INTO guardian_headlines (film, at, headlines) VALUES (?, ?, ?)',
                ).run(film, now, JSON.stringify(headlines))
              }),
            ),
          search: (film, search) =>
            Effect.gen(function* () {
              if (key === undefined) return null
              const answer = yield* transport
                .answer(
                  PROFILE,
                  film,
                  live(search, key).pipe(
                    Effect.provideService(Environment, environment),
                  ),
                )
                .pipe(
                  Effect.timeoutOrElse({
                    duration: LONGEST_ASK,
                    orElse: () =>
                      Effect.fail(
                        new SourceFailure({
                          reason: 'timed out',
                          transient: false,
                        }),
                      ),
                  }),
                  Effect.result,
                )
              if (Result.isFailure(answer)) {
                yield* Effect.logWarning(
                  `guardian: ${answer.failure.reason === 'limit' ? 'limit' : failureKind(answer.failure)}`,
                )
                return null
              }
              return list(
                field(field(answer.success, 'response'), 'results'),
              ).flatMap((result) => articleOf(result) ?? [])
            }),
        })
      }),
    )
}

/** Deletes what expired as the process starts and every hour after, whether
 * or not a page asks. Creates no file where there is none. */
export const guardianExpiryLayer = Layer.effectDiscard(
  Effect.gen(function* () {
    const { cache } = (yield* Environment).paths
    const sweep = Effect.suspend(() =>
      cache === undefined || !existsSync(cache)
        ? Effect.void
        : withFile((db, now) => {
            writing(() => undefined)(db, now)
            // What it deleted is in the `-wal` until that is emptied.
            db.exec('PRAGMA wal_checkpoint(TRUNCATE)')
          }),
    ).pipe(
      Effect.catchCause((cause) =>
        Effect.logError('guardian: could not delete expired', cause),
      ),
    )
    yield* Effect.forkScoped(
      Effect.forever(Effect.andThen(sweep, sleepWithoutHolding(HOUR_MS))),
    )
  }),
)
