// `evaluate --replay-sessions` (#553): each Session's first request, rerun
// with today's engine on the day it was asked, against what that Session
// went on to refuse. The baseline the fixes of map #454 measure against.
//
// One read-only connection, as `evaluate`'s offline cut: TEMP views shadow
// the Facts and Sessions with only those dated before the cut, which moves
// from Session to Session. Nothing is written, and the Aposta is left out
// (it is a draw, not the Regra).

import { Effect } from 'effect'
import {
  isMapping,
  isSequence,
  pyStrValue,
  type YamlMapping,
  type YamlValue,
} from '../data/yaml.ts'
import {
  inheritConstraints,
  readConstraints,
} from '../recommendation/constraints/index.ts'
import type { Constraint } from '../recommendation/constraints.ts'
import { rankRequestOn } from '../recommendation/recommend.ts'
import type { EngineServices } from '../runtime/Engine.ts'
import type { EngineError } from '../runtime/EngineError.ts'
import { Run } from '../runtime/Run.ts'
import { billboardSource } from '../sessions/facts.ts'
import { readSession, sessionIds, sessionVersions } from '../sessions/file.ts'
import { versionRequest } from '../sessions/redo-request.ts'
import { storedIn } from '../sessions/redo.ts'
import { num, text } from '../sqlite/row.ts'
import { Sqlite, type Connection, type SqliteError } from '../sqlite/Sqlite.ts'

/** How many films of the top each Session is measured on. */
const TOP = 5

/** A film released before this year counts as old. */
const OLD_BEFORE = 1970

/** The tables cut at the Session's date, with their date column. */
const CUT_TABLES = [
  'notas',
  'ja_visto',
  'declarados',
  'relatos',
  'vetos',
  'sessoes',
  'reacoes',
] as const

export interface ReplayedFilm {
  readonly id: string
  readonly title: string
  readonly year: number | null
}

/** One Session, replayed. */
export interface SessionReplay {
  readonly session: string
  readonly date: string
  readonly attendees: ReadonlyArray<string>
  readonly top5: ReadonlyArray<ReplayedFilm>
  /** The films of the top 5 the Session refused. */
  readonly refused: ReadonlyArray<string>
  /** How many of the top 5 were later Já vi or Trocado in the Session. */
  readonly refusedTop5: number
  /** The mean IMDb votes of the top 5; null when it is empty. */
  readonly meanVotesTop5: number | null
  /** The share of the top 5 released before 1970; null when empty. */
  readonly before1970Top5: number | null
}

/** Each metric averaged over the Sessions; null without any. */
export interface ReplaySummary {
  readonly sessions: number
  readonly refusedTop5: number | null
  readonly meanVotesTop5: number | null
  readonly before1970Top5: number | null
}

export interface SessionsReplay {
  readonly date: string
  readonly sessions: ReadonlyArray<SessionReplay>
  readonly summary: ReplaySummary
}

/** A Session to replay: its first version's request, read beforehand. */
interface Replayable {
  readonly session: string
  readonly date: string
  readonly front: YamlMapping
  readonly request: ReturnType<typeof versionRequest>
  readonly asked: ReadonlyArray<Constraint>
}

const listOf = (value: YamlValue | undefined): ReadonlyArray<YamlValue> =>
  value !== undefined && value !== null && isSequence(value) ? value : []

const REFUSED_CAUSES = new Set(['seen', 'swapped'])

/** What the Session refused in any version: the Trocados of each one
 * (`swapped`), what left a later version as Já vi or Trocado, and the Já
 * vistos the Cartaz recorded. */
const refusedIn = (
  db: Connection,
  replayable: Replayable,
): Effect.Effect<Set<string>, SqliteError> =>
  Effect.gen(function* () {
    const refused = new Set<string>()
    for (const version of sessionVersions(replayable.front)) {
      for (const id of listOf(version.get('swapped')))
        refused.add(pyStrValue(id))
      for (const drop of listOf(version.get('dropped')).filter(isMapping))
        if (REFUSED_CAUSES.has(pyStrValue(drop.get('cause') ?? null)))
          refused.add(pyStrValue(drop.get('id') ?? null))
    }
    const seen = yield* db.all(
      'SELECT DISTINCT filme_id FROM main.ja_vistos WHERE fonte = ?',
      billboardSource(replayable.session),
    )
    for (const row of seen) refused.add(text(row, 'filme_id'))
    return refused
  })

/** The Sessions with a first version that listed films, oldest first. */
const replayable: Effect.Effect<
  Replayable[],
  EngineError,
  EngineServices | Run
> = Effect.gen(function* () {
  const found: Replayable[] = []
  for (const session of yield* sessionIds) {
    const file = yield* readSession(session).pipe(
      Effect.orElseSucceed(() => null),
    )
    if (file === null) continue
    const front = file.frontmatter
    const [first] = sessionVersions(front)
    if (first === undefined || listOf(first.get('recommendation')).length === 0)
      continue
    const request = inheritConstraints(versionRequest(first), storedIn(first))
    found.push({
      session,
      date: pyStrValue(front.get('date') ?? null),
      front,
      request,
      asked: [
        ...(yield* readConstraints(request)),
        ...(request.constraints ?? []),
      ],
    })
  }
  return found.sort((a, b) =>
    a.date === b.date
      ? a.session.localeCompare(b.session)
      : a.date.localeCompare(b.date),
  )
})

/** The TEMP views, cut at the date in `corte_replay`. */
const prepareCut = (db: Connection): Effect.Effect<void, SqliteError> =>
  Effect.gen(function* () {
    yield* db.exec('CREATE TEMP TABLE corte_replay (data TEXT)')
    yield* db.exec("INSERT INTO corte_replay VALUES ('')")
    for (const table of CUT_TABLES)
      yield* db.exec(`
        CREATE TEMP VIEW ${table} AS
        SELECT * FROM main.${table} WHERE data < (SELECT data FROM corte_replay)
      `)
    // A view of the main schema reads the main tables, past the TEMP views
    // above: `ja_vistos` is shadowed by a TEMP copy of itself.
    const seen = yield* db.get(
      "SELECT sql FROM main.sqlite_schema WHERE name = 'ja_vistos'",
    )
    yield* db.exec(
      text(seen!, 'sql').replace('CREATE VIEW', 'CREATE TEMP VIEW'),
    )
  })

/** Moves the cut to `date`: `notas_vigentes`, a TEMP table as in the
 * offline cut, is built again from the views. */
const cutAt = (
  db: Connection,
  date: string,
): Effect.Effect<void, SqliteError> =>
  Effect.gen(function* () {
    yield* db.run('UPDATE corte_replay SET data = ?', date)
    yield* db.exec('DROP TABLE IF EXISTS temp.notas_vigentes')
    const view = yield* db.get(
      "SELECT sql FROM main.sqlite_schema WHERE name = 'notas_vigentes'",
    )
    yield* db.exec(
      text(view!, 'sql').replace('CREATE VIEW', 'CREATE TEMP TABLE'),
    )
    yield* db.exec(
      'CREATE INDEX temp.vigentes_por_pessoa ON notas_vigentes(pessoa, filme_id)',
    )
  })

const mean = (values: ReadonlyArray<number>): number | null =>
  values.length === 0
    ? null
    : values.reduce((sum, v) => sum + v, 0) / values.length

/** One Session's first request at its date, and its measures. */
const replayOne = (
  db: Connection,
  replay: Replayable,
): Effect.Effect<
  SessionReplay,
  EngineError | SqliteError,
  EngineServices | Run
> =>
  Effect.gen(function* () {
    const run = yield* Run
    yield* cutAt(db, replay.date)
    const { request } = replay
    const ranked = yield* rankRequestOn(
      db,
      { ...request, session: replay.session },
      TOP,
      replay.asked,
    ).pipe(
      Effect.provideService(Run, {
        ...run,
        today: replay.date,
        warn: () => Effect.void,
      }),
    )
    const top5 = ranked.films.slice(0, TOP)
    const ids = top5.map((film) => film.id)
    const votes = yield* db.all(
      'SELECT votos FROM filmes WHERE id IN (SELECT value FROM json_each(?))',
      JSON.stringify(ids),
    )
    const refusedAll = yield* refusedIn(db, replay)
    const refused = ids.filter((id) => refusedAll.has(id))
    return {
      session: replay.session,
      date: replay.date,
      attendees: [...ranked.attendees],
      top5: top5.map(({ id, title, year }) => ({ id, title, year })),
      refused,
      refusedTop5: refused.length,
      meanVotesTop5: mean(votes.map((row) => num(row, 'votos'))),
      before1970Top5:
        top5.length === 0
          ? null
          : top5.filter((film) => film.year !== null && film.year < OLD_BEFORE)
              .length / top5.length,
    }
  })

const meanOf = (
  sessions: ReadonlyArray<SessionReplay>,
  value: (s: SessionReplay) => number | null,
): number | null =>
  mean(sessions.map(value).filter((v): v is number => v !== null))

/** `evaluate --replay-sessions`: every Session with a listed first
 * version, replayed at its date. */
export const replaySessions: Effect.Effect<
  SessionsReplay,
  EngineError | SqliteError,
  EngineServices | Run
> = Effect.gen(function* () {
  const run = yield* Run
  const sessions = yield* replayable
  const replayed = yield* (yield* Sqlite).read(
    (db) =>
      Effect.gen(function* () {
        yield* db.exec('BEGIN')
        yield* prepareCut(db)
        const out: SessionReplay[] = []
        for (const replay of sessions) out.push(yield* replayOne(db, replay))
        return out
      }),
    // The cut's TEMP tables die with a connection of its own.
    { temporary: true },
  )
  return {
    date: run.today,
    sessions: replayed,
    summary: {
      sessions: replayed.length,
      refusedTop5: meanOf(replayed, (s) => s.refusedTop5),
      meanVotesTop5: meanOf(replayed, (s) => s.meanVotesTop5),
      before1970Top5: meanOf(replayed, (s) => s.before1970Top5),
    },
  }
})
