import type { DatabaseSync, SQLOutputValue } from 'node:sqlite'
import { Clock, Effect } from 'effect'
import { titleAndYear } from '../catalog/search.ts'
import {
  accountById,
  accountByPerson,
  existingUsers,
  readAccounts,
} from '../data/DataStore.ts'
import { accountLimits } from '../data/yaml.ts'
import { groupLimit } from '../households/child-limit.ts'
import { requireAdmin } from '../households/playback-gate.ts'
import { readPersonBySlug } from '../people/people.ts'
import { engineError } from '../runtime/EngineError.ts'
import { AccountAccess, Run } from '../runtime/Run.ts'
import { text } from '../sqlite/row.ts'
import { Sqlite } from '../sqlite/Sqlite.ts'
import { failureReportOf, reportText, type FailureReport } from './fields.ts'
import { bareJpeg } from './image.ts'
import { joinFailure } from './join.ts'
import { withReports } from './store.ts'

// The Relatórios de falha (#2923): kept as they come, read by an admin in Operações.

/** Whether "Relatar problema" takes a text and an image from `watchers`
 * (#2928): not from a child, nor from a slug that is nobody's, which says
 * nothing of who watched. */
export const failureReportTakesWords = (watchers: readonly string[]) =>
  groupLimit(watchers).pipe(
    Effect.map((child) => child === null),
    Effect.catchTag('EngineError', () => Effect.succeed(false)),
  )

/** The Conta a report is hers: the one that asks, else the own Conta of the
 * first of `watchers`. None when a child watched, which looks the same as
 * someone without a Conta: nothing kept says that a child did. */
const reporterOf = Effect.fnUntraced(function* (watchers: readonly string[]) {
  if (!(yield* failureReportTakesWords(watchers))) return null
  const access = yield* AccountAccess
  if (access !== null) return access.account
  const [first] = watchers
  if (first === undefined || !(yield* existingUsers)) return null
  return yield* readAccounts((db) => accountByPerson(db, first)?.id ?? null)
})

/** How long the same Falha, of the same Conta on the same title, only
 * counts. */
const REPEAT_MS = 600_000

/** The report that this one repeats, if any. Someone without a Conta is told
 * from another only by the title. */
const repeated = (
  db: DatabaseSync,
  failure: number,
  account: string | null,
  { client, film, episodeId }: FailureReport,
  since: string,
) =>
  db
    .prepare(
      `SELECT id FROM reports WHERE failure = ? AND account IS ? AND at > ?
         AND report ->> 'client' = ? AND report ->> 'film' IS ? AND report ->> 'episodeId' IS ?
       ORDER BY id DESC LIMIT 1`,
    )
    .get(failure, account, since, client, film ?? null, episodeId ?? null)?.[
    'id'
  ]

/** The Falha the server already counted for the same request (#2929): the
 * page only says who met it and where. */
const ofRequest = (db: DatabaseSync, { client, request }: FailureReport) => {
  if (client === 'server' || request === undefined) return undefined
  const failure = db
    .prepare(`SELECT failure FROM reports WHERE report ->> 'request' = ?`)
    .get(request)?.['failure']
  return failure === undefined
    ? undefined
    : { failure: Number(failure), news: null }
}

/** Past `most` reports, the Falha with the most loses its oldest: a flood
 * drops its own. */
const makeRoom = (db: DatabaseSync, most: number) =>
  db
    .prepare(
      `DELETE FROM reports WHERE (SELECT COUNT(*) FROM reports) > ? AND id =
         (SELECT MIN(id) FROM reports GROUP BY failure ORDER BY COUNT(*) DESC LIMIT 1)`,
    )
    .run(most)

/** Past `most` images, whoever has the most loses her oldest, and the report
 * stays. Everyone without a Conta counts as one. */
const makeImageRoom = (db: DatabaseSync, most: number) =>
  db
    .prepare(
      `DELETE FROM images WHERE (SELECT COUNT(*) FROM images) > ? AND id =
         (SELECT MIN(id) FROM images JOIN reports USING (id)
          GROUP BY account ORDER BY COUNT(*) DESC LIMIT 1)`,
    )
    .run(most)

/** What someone adds to a report by "Relatar problema" (#2928). */
interface Words {
  readonly text?: unknown
  /** A JPEG, whole. */
  readonly image?: Uint8Array | undefined
}

/** Keeps what `report` may say (`failureReportOf`) and counts it in its Falha
 * (`joinFailure`). `watchers` are the Pessoas who were watching, already
 * checked by the edge; none for someone it does not know. Gives the number of
 * the report, or of the one it repeats, and what the admins are told
 * (`sendFailureNews`). With `button`, she sent it herself: it is kept even if
 * it repeats another, with her text and image unless a child watched. */
export const keepFailureReport = Effect.fnUntraced(function* (input: {
  readonly watchers: readonly string[]
  readonly report: unknown
  readonly button?: Words | undefined
}) {
  const { button } = input
  const said = failureReportOf(input.report)
  if (said === undefined)
    return yield* engineError('invalid_usage', 'relatório de falha inválido')
  const words =
    button && (yield* failureReportTakesWords(input.watchers)) ? button : {}
  const text = reportText(words.text)
  const image = words.image && bareJpeg(words.image)
  if (words.image && !image)
    return yield* engineError('invalid_usage', 'imagem inválida')
  const report: FailureReport = {
    ...said,
    ...(button && { button: true }),
    ...(text && { text }),
  }
  // The server's own is nobody's, whoever the request was from (#2929).
  const account =
    report.client === 'server' ? null : yield* reporterOf(input.watchers)
  const { failure_reports: limits } = yield* accountLimits
  const { today } = yield* Run
  const now = yield* Clock.currentTimeMillis
  const iso = (time: number) => new Date(time).toISOString()
  const kept = yield* withReports(today, (db) => {
    const joined =
      ofRequest(db, report) ??
      joinFailure(
        db,
        report,
        today,
        limits.new_failures_per_day,
        report.client === 'server' || account !== null,
      )
    if (joined === null) return null
    const since = iso(now - REPEAT_MS)
    const same = repeated(db, joined.failure, account, report, since)
    if (same !== undefined && !button) {
      // The page's own report of the newest request is on its way.
      if (report.client === 'server' && report.request)
        db.prepare(
          `UPDATE reports SET report = json_set(report, '$.request', ?) WHERE id = ?`,
        ).run(report.request, same)
      return { id: Number(same), ...joined }
    }
    const { lastInsertRowid } = db
      .prepare(
        'INSERT INTO reports (day, at, account, report, failure) VALUES (?, ?, ?, ?, ?)',
      )
      .run(today, iso(now), account, JSON.stringify(report), joined.failure)
    if (image) {
      db.prepare('INSERT INTO images VALUES (?, ?)').run(lastInsertRowid, image)
      makeImageRoom(db, limits.images_kept)
    }
    makeRoom(db, limits.kept)
    return { id: Number(lastInsertRowid), ...joined }
  })
  return (
    kept ??
    (yield* engineError('rate_limited', 'falhas novas demais num dia só'))
  )
})

const IMAGE = '(SELECT image FROM images WHERE id = reports.id) AS image'

/** The reports of a Conta, oldest first, as "Baixar meus dados" gives
 * them (#2925): everything kept about each. */
export const reportsOf = Effect.fnUntraced(function* (account: string) {
  const { today } = yield* Run
  const rows = yield* withReports(today, (db) =>
    db
      .prepare(`SELECT *, ${IMAGE} FROM reports WHERE account = ? ORDER BY id`)
      .all(account),
  )
  return rows.map((row) => ({
    id: Number(row['id']),
    at: text(row, 'at'),
    report: JSON.parse(text(row, 'report')) as FailureReport,
    image: row['image'] as Uint8Array | null,
  }))
})

/** Deletes the reports of a Conta that is going, bytes and all (#2925). Their
 * Falhas stay: nothing in them is hers. */
export const forgetReports = Effect.fnUntraced(function* (account: string) {
  const { today } = yield* Run
  yield* withReports(
    today,
    (db) => db.prepare('DELETE FROM reports WHERE account = ?').run(account),
    // SQLite refuses it inside a transaction.
    (db) => db.exec('PRAGMA wal_checkpoint(TRUNCATE)'),
  )
})

/** A Relatório de falha as an admin reads it. */
export interface KeptReport {
  /** Its number, never used again. */
  readonly id: number
  /** The instant it came, in UTC. */
  readonly at: string
  /** The number of its Falha. */
  readonly failure: number
  /** The name of the Conta's Pessoa; null for someone without a Conta. */
  readonly account: string | null
  readonly title: {
    readonly title: string
    readonly year: number | null
  } | null
  readonly report: FailureReport
}

const accountName = Effect.fnUntraced(function* (id: string) {
  const account = yield* readAccounts((db) => accountById(db, id))
  return account && (yield* readPersonBySlug(account.person)).name
})

/** A row of `reports` as an admin reads it. */
export const readReport = Effect.fnUntraced(function* (
  row: Readonly<Record<string, SQLOutputValue>>,
) {
  const report = JSON.parse(text(row, 'report')) as FailureReport
  const account = row['account']
  const { film } = report
  const sqlite = yield* Sqlite
  const kept: KeptReport = {
    id: Number(row['id']),
    at: text(row, 'at'),
    failure: Number(row['failure']),
    account: typeof account === 'string' ? yield* accountName(account) : null,
    title:
      (film && (yield* sqlite.read((db) => titleAndYear(db, film)))) || null,
    report,
  }
  return kept
})

export const admin = requireAdmin('só um admin lê os relatórios de falha')

/** The newest reports, for an admin. */
export const failureReports = Effect.gen(function* () {
  yield* admin
  const { today } = yield* Run
  const rows = yield* withReports(today, (db) =>
    db.prepare('SELECT * FROM reports ORDER BY id DESC LIMIT 50').all(),
  )
  return yield* Effect.forEach(rows, readReport)
})

/** Every title the Catálogo has for a film: what `failures.ts` keeps out of
 * a public place. */
const titlesOf = (film: string) =>
  Effect.flatMap(Sqlite, (sqlite) =>
    sqlite.read((db) =>
      Effect.map(
        db.all(
          `SELECT titulo FROM titulos WHERE filme_id = ?1
           UNION SELECT titulo FROM filmes WHERE id = ?1
           UNION SELECT titulo_original FROM filmes WHERE id = ?1 AND titulo_original IS NOT NULL`,
          film,
        ),
        (rows) => rows.map((row) => text(row, 'titulo')),
      ),
    ),
  )

/** One report by its number, for an admin, with its image (a JPEG, in
 * base64) and every title of its film; null once it is deleted. */
export const failureReport = Effect.fnUntraced(function* (id: number) {
  yield* admin
  const { today } = yield* Run
  const row = yield* withReports(today, (db) =>
    db.prepare(`SELECT *, ${IMAGE} FROM reports WHERE id = ?`).get(id),
  )
  if (row === undefined) return null
  const image = row['image'] as Uint8Array | null
  const kept = yield* readReport(row)
  return {
    ...kept,
    titles: kept.report.film ? yield* titlesOf(kept.report.film) : [],
    image: image && Buffer.from(image).toString('base64'),
  }
})
