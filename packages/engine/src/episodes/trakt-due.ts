import { Effect } from 'effect'
import { DataStore, ENGINE_AUTHOR } from '../data/DataStore.ts'
import { AccountAccess } from '../runtime/Run.ts'
import { text } from '../sqlite/row.ts'
import { Sqlite } from '../sqlite/Sqlite.ts'
import { readHistory } from './facts.ts'
import { sendEpisodes } from './trakt.ts'

// What her Trakt is owed once an Episódio has its IMDb id (#4083): `trakt-due/<slug>.json`, the ids of the marks and
// of the ratings that could not go before. It is written with the move that gives the ids, and goes only when Trakt
// took them, so neither Trakt being out nor a restart loses one. A mark that Trakt has, or may have, is not sent again,
// even when its rating is (#4779). What is sent is her line of today: one she took out since goes nowhere.

const FOLDER = 'trakt-due'
const traktDueFile = (slug: string) => `${FOLDER}/${slug}.json`

/** The ids of the Episódios whose mark, and whose rating, are to be sent. */
export interface TraktDue {
  readonly history: ReadonlyArray<string>
  readonly ratings: ReadonlyArray<string>
}

const readDue = (path: string) =>
  Effect.gen(function* () {
    const body = yield* (yield* DataStore).read(path)
    return body === null
      ? { history: [], ratings: [] }
      : (JSON.parse(body) as TraktDue)
  })

const writeDue = (path: string, due: TraktDue) =>
  Effect.flatMap(DataStore, (store) =>
    due.history.length + due.ratings.length === 0
      ? store.remove(path)
      : store.write(path, `${JSON.stringify(due)}\n`),
  )

/** Adds to what `slug`'s Trakt is owed, inside the caller's write. */
export const oweTrakt = (slug: string, due: TraktDue) =>
  Effect.gen(function* () {
    if (due.history.length + due.ratings.length === 0) return
    const path = traktDueFile(slug)
    const owed = yield* readDue(path)
    yield* writeDue(path, {
      history: [...new Set([...owed.history, ...due.history])],
      ratings: [...new Set([...owed.ratings, ...due.ratings])],
    })
  })

const sendOwed = (path: string, nameOf: ReadonlyMap<string, string>) =>
  Effect.gen(function* () {
    const slug = path.slice(FOLDER.length + 1, -'.json'.length)
    const due = yield* readDue(path)
    const lines = new Map(
      (yield* readHistory(slug)).map((line) => [line.episode, line]),
    )
    const linesOf = (ids: ReadonlyArray<string>) =>
      ids.flatMap((id) => lines.get(id) ?? [])
    const { warnings, taken, marked } = yield* sendEpisodes(
      { slug, name: nameOf.get(slug) ?? slug },
      {
        history: linesOf(due.history).filter((line) => !line.ratingOnly),
        ratings: linesOf(due.ratings).filter(({ rating }) => rating !== null),
      },
    )
    // Only how many: never whose.
    const again = due.history.every((id) => marked.has(id))
      ? '; only the ratings are sent again later'
      : '; they are sent again later'
    if (warnings.length > 0)
      yield* Effect.logWarning(
        `Trakt: ${warnings.length} warnings about episodes that got their IMDb id${taken ? '' : again}`,
      )
    if (!taken && marked.size === 0) return
    const sent = [
      taken ? new Set(due.history) : marked,
      new Set(taken ? due.ratings : []),
    ] as const
    yield* (yield* DataStore)
      .transactionFiles(
        { author: ENGINE_AUTHOR, message: 'trakt sent episodes' },
        () =>
          // What was added meanwhile stays.
          Effect.flatMap(readDue(path), (owed) =>
            writeDue(path, {
              history: owed.history.filter((id) => !sent[0].has(id)),
              ratings: owed.ratings.filter((id) => !sent[1].has(id)),
            }),
          ),
      )
      .pipe(Effect.provideService(AccountAccess, null))
  })

/** Sends to each Trakt what it is owed; what fails stays for the next time. */
export const sendTraktDue = Effect.gen(function* () {
  const paths = yield* (yield* DataStore).list(FOLDER)
  if (paths.length === 0) return
  const people = yield* (yield* Sqlite).read((db) =>
    db.all('SELECT slug, nome FROM pessoas'),
  )
  const nameOf = new Map(
    people.map((row) => [text(row, 'slug'), text(row, 'nome')]),
  )
  yield* Effect.forEach(paths, (path) => sendOwed(path, nameOf), {
    discard: true,
  })
}).pipe(
  Effect.catch((error) =>
    Effect.logWarning(
      'Trakt: the episodes that got their IMDb id were not sent',
      error,
    ),
  ),
)
