import { isDeepStrictEqual } from 'node:util'
import { Clock, Effect } from 'effect'
import {
  type OutsideEntry,
  haveOutsideEntries,
  type OutsideRange,
  outsideEntriesOf,
} from '../catalog/anime-entries.ts'
import { DataStore, ENGINE_AUTHOR } from '../data/DataStore.ts'
import { InImportPreview } from './preview.ts'
import { resolvePerson } from '../people/people.ts'
import { ratingsInForce } from '../people/facts.ts'
import { childAgeOn, type Person } from '../people/Person.ts'
import { ownSignIn, Run } from '../runtime/Run.ts'
import { ServiceWake } from '../runtime/ServiceWake.ts'
import {
  ACCESS_REVOKED,
  type EntryFields,
  type LiveService,
} from '../sources/connected-service.ts'
import { logServiceFailure, type SourceFailure } from '../sources/failure.ts'
import { type Connection, Sqlite } from '../sqlite/Sqlite.ts'
import { numOrNull, text } from '../sqlite/row.ts'
import {
  type Here,
  planOf,
  type Plan,
  undoOfEntry,
  withFile,
} from './mal-plan.ts'
import {
  basisNow,
  basisOf,
  type MalEntry,
  type MalField,
  type MalFields,
  type MalRecord,
  readSends,
  writeSends,
} from './mal-record.ts'
import { agreements, LEASE_MS } from './service-agreement.ts'
import {
  type LeasedAccount,
  claim,
  failed,
  oneWrite,
  saveResult,
} from './service-lease.ts'
import type { ServiceEntry } from './service-list.ts'
import type { Match } from './service-match.ts'
import type { Observation } from './service-agreement.ts'
import { local } from './service-snapshot.ts'

// Sending to MyAnimeList (#4199), which the Finder never reads. Under the lease of a sync, it takes what she has in the
// Finder now, whoever brought it, against what is known of each entry (`mal-plan.ts`), and writes it a few at a time: each batch
// is written down before it goes, and as open until it is answered, so one that is cut short goes again. Nothing goes until she
// brings a file of her list, the only way to know what is there.

const DAY_MS = 86_400_000
const UNDO_MS = 30 * DAY_MS
/** For this long her word that a title is not there stands: later she may have
 * added it herself. */
const WORD_MS = DAY_MS
const AT_ONCE = 20
/** A sync stops here, and what is left goes in the next one. */
const BUDGET_MS = LEASE_MS / 2

const ID = 'myanimelist'

interface Place {
  readonly title: string
  readonly here: Here
}

// The Finder's side

/** What the Finder shows of hers, by the agreement's places: her own, and the
 * Nota, the film seen and the one planned that came only by a file or by
 * another service. Nothing of what is "só eu", nor a Nota the Finder
 * calculated from the ones of a show's episodes or parts: nobody gave it. */
const shownOf = Effect.fnUntraced(function* (db: Connection, person: Person) {
  const { shown } = db.releases()
  const is = new Map<string, Observation['value']>()
  const ids = new Set<string>()
  for (const [place, { id, value }] of yield* local(db, person)) {
    is.set(place, value)
    ids.add(id)
  }
  const { slug } = person
  for (const row of yield* db.all(
    `SELECT filme_id, 'watched' AS campo, NULL AS nota FROM watch_facts
      WHERE pessoa = ?1 AND privada = 0
     UNION SELECT filme_id, 'state', NULL FROM watchlist WHERE pessoa = ?1
     UNION SELECT filme_id, 'rated', nota FROM ${ratingsInForce('public')}
      WHERE pessoa = ?1 AND tipo = 'nota' AND par_a_par = 0
        AND fato_id NOT LIKE 'notas_de_episodios:%'`,
    slug,
  )) {
    const id = shown(text(row, 'filme_id'))
    const field = text(row, 'campo')
    ids.add(id)
    const place = `${field} ${id}`
    // The one of several releases that counts is the Finder's own.
    if (field === 'rated')
      is.set(place, Math.max(1, Math.round(Number(row.nota) * 2)))
    else if (!is.has(place))
      is.set(place, field === 'state' ? 'planned' : 'watched')
  }
  return { is, ids }
})

const isStateHere = (value: unknown): value is NonNullable<Here['state']> =>
  value === 'planned' || value === 'paused' || value === 'left'

const whole = ({ first, last, from, to }: OutsideRange) =>
  from === null || to === null || last - first === to - from

/** Whether every episode it will ever have is out: the show ended, or a later
 * entry goes on from it. */
const isClosed = (
  entry: OutsideEntry,
  entries: readonly OutsideEntry[],
  ranges: readonly OutsideRange[],
  ended: boolean,
) => {
  if (ended) return true
  const end = ({ season, to }: OutsideRange) => (season ?? 0) * 1e6 + (to ?? 0)
  const mine = Math.max(...ranges.map(end))
  return entries.some(
    (other) =>
      other !== entry &&
      other.sites.some(({ ranges }) => ranges.some((one) => end(one) > mine)),
  )
}

const lengthOf = (
  entry: OutsideEntry,
  entries: readonly OutsideEntry[],
  ranges: readonly OutsideRange[],
  ended: boolean,
) => {
  if (entry.unresolved !== null || !isClosed(entry, entries, ranges, ended))
    return null
  let length = 0
  for (const { first, last } of ranges.toSorted((a, b) => a.first - b.first)) {
    if (first > length + 1) return null
    length = Math.max(length, last)
  }
  return length
}

/** Each entry the map gives for the anime she has something of, with what the
 * Finder has of it. A show in more than one entry has a Nota and a state no
 * one can place: neither goes. */
const placesOf = Effect.fnUntraced(function* (
  person: Person,
  sends: MalRecord['entries'],
) {
  const ledger = yield* agreements(person.slug)
  const sqlite = yield* Sqlite
  const { is, episodes, facts } = yield* sqlite.read((db) =>
    Effect.gen(function* () {
      const { is, ids: here } = yield* shownOf(db, person)
      const ids = JSON.stringify([
        ...new Set([
          ...here,
          ...[...ledger.values()].map(({ id }) => id),
          // What came by a file may have left with it.
          ...[...sends.values()].flatMap(({ sent, title }) =>
            sent?.length && title !== undefined ? [title] : [],
          ),
        ]),
      ])
      const episodes = new Map<string, string>()
      const shows = new Set<string>()
      for (const row of yield* db.all(
        `SELECT id, serie_id, temporada, numero FROM episodios
         WHERE id IN (SELECT value FROM json_each(?))`,
        ids,
      )) {
        const show = text(row, 'serie_id')
        shows.add(show)
        episodes.set(
          `${show} ${numOrNull(row, 'temporada')} ${numOrNull(row, 'numero')}`,
          text(row, 'id'),
        )
      }
      const facts = new Map(
        (yield* db.all(
          `SELECT f.id, f.kind, f.ano_fim FROM filmes f
           WHERE (f.id IN (SELECT value FROM json_each(?1))
               OR f.id IN (SELECT value FROM json_each(?2)))
             AND f.id NOT IN (SELECT filme_id FROM adultos)`,
          ids,
          JSON.stringify([...shows]),
        )).map((row) => [
          text(row, 'id'),
          {
            film: text(row, 'kind') !== 'show',
            ended: numOrNull(row, 'ano_fim') !== null,
          },
        ]),
      )
      return { is, episodes, facts }
    }),
  )
  const now = (place: string) =>
    is.get(place) ?? (ledger.get(place)?.value === null ? null : undefined)
  const watch = (id: string | undefined) => {
    const value = id === undefined ? undefined : now('watched ' + id)
    return value === 'watched' ? 'seen' : value === null ? 'removed' : 'none'
  }
  const places = new Map<number, Place>()
  const several = new Set<number>()
  for (const title of yield* haveOutsideEntries([...facts.keys()])) {
    const { film, ended } = facts.get(title)!
    yield* Effect.yieldNow
    const entries = yield* outsideEntriesOf(title)
    const single = entries.length === 1
    const [score, state] = [now('rated ' + title), now('state ' + title)]
    const absent: MalField[] = []
    if (single && score === undefined) absent.push('score')
    if (single && state === undefined) absent.push('status')
    if (film && now('watched ' + title) === undefined) absent.push('progress')
    for (const entry of entries)
      for (const { site, id, ranges } of entry.sites) {
        if (site !== 'mal' || ranges.length === 0) continue
        if (places.has(id) || (film && !single)) {
          several.add(id)
          continue
        }
        places.set(id, {
          title,
          here: {
            absent,
            length: film ? 1 : lengthOf(entry, entries, ranges, ended),
            score:
              single && score !== 'watched' ? (score as number) : undefined,
            state: !single
              ? undefined
              : state === null || isStateHere(state)
                ? state
                : undefined,
            seen: (episode) => {
              if (film) return episode === 1 ? watch(title) : 'none'
              const range = ranges.find(
                (one) =>
                  one.first <= episode && episode <= one.last && whole(one),
              )
              if (!range || range.from === null) return 'none'
              return watch(
                episodes.get(
                  `${title} ${range.season} ${range.from + episode - range.first}`,
                ),
              )
            },
          },
        })
      }
  }
  // Nobody knows which one it is.
  for (const id of several) places.delete(id)
  return places
})

// The batches

interface Op {
  readonly id: number
  /** As it was written down before it went. */
  readonly entry: MalEntry
  /** As it was before that: a refusal leaves it so. */
  readonly prior: MalEntry
  readonly fields: EntryFields | null
}

const fieldsOf = (entry: MalEntry, fields: readonly MalField[]): EntryFields =>
  Object.fromEntries(fields.map((field) => [field, entry.known![field]]))

/** The undo of a record is over by then: what it had is forgotten. */
const untilOf = ({ since }: MalRecord) =>
  since === undefined ? null : since + UNDO_MS

/** Keeps from going what she has now and was not there: after an undo, only
 * what she changes goes. */
const holding = (
  record: MalRecord,
  places: ReadonlyMap<number, Place>,
): MalRecord => {
  const entries = new Map(record.entries)
  for (const [id, { title, here }] of places) {
    const old = entries.get(id) ?? { known: null, title }
    let progress = 0
    while (here.seen(progress + 1) === 'seen') progress++
    // From her own count on, when the first ones are not marked here.
    const base = (old.before === undefined ? old.known : old.before)?.progress
    if (base !== undefined && progress < base) {
      progress = base
      while (here.seen(progress + 1) === 'seen') progress++
    }
    if (!entries.has(id) && !progress && !here.score && !here.state) continue
    entries.set(id, {
      ...old,
      held: { progress, score: here.score ?? 0, state: here.state ?? null },
    })
  }
  return { ...record, undoing: 'held', entries }
}

type Prepared = { readonly record: MalRecord; readonly ops: readonly Op[] }

const opOf = (id: number, prior: MalEntry, plan: Plan): Op | null =>
  plan.do === 'put'
    ? {
        id,
        prior,
        entry: plan.entry,
        fields: fieldsOf(plan.entry, plan.fields),
      }
    : plan.do === 'remove'
      ? { id, prior, entry: plan.entry, fields: null }
      : null

/** `refused`: the ones it did not take in this run. */
const undoing = (record: MalRecord, refused: ReadonlySet<number>): Prepared => {
  const entries = new Map(record.entries)
  const ops: Op[] = []
  let left = 0
  for (const [id, entry] of record.entries) {
    if (refused.has(id)) continue
    const plan = undoOfEntry(entry)
    const op = opOf(id, entry, plan)
    if (!op) {
      entries.set(id, plan.entry)
      continue
    }
    if (ops.length === AT_ONCE) {
      left++
      continue
    }
    ops.push(op)
    entries.set(id, op.entry)
  }
  if (ops.length > 0) return { record: { ...record, entries, left }, ops }
  const { undoing: _undoing, since, left: _left, ...over } = record
  // What it did not take may still be undone, until the 30 days are over.
  const stayed = [...entries.values()].filter(
    ({ touched }) => touched?.length,
  ).length
  return {
    record: {
      ...over,
      entries,
      ...(stayed > 0 && { stayed, ...(since !== undefined && { since }) }),
    },
    ops,
  }
}

const sendingOf = (
  record: MalRecord,
  places: ReadonlyMap<number, Place>,
  now: number,
  went: ReadonlySet<number>,
): Prepared => {
  const entries = new Map(record.entries)
  const ops: Op[] = []
  const asks: { id: number; title: string }[] = []
  let left = 0
  const until = untilOf(record)
  const isOver = until !== null && now >= until
  if (isOver)
    for (const [id, { touched, ...entry }] of entries)
      if (touched) entries.set(id, entry)
  for (const [id, { title, here }] of places) {
    // What changed since it went is for the next sync.
    if (went.has(id)) continue
    const old = entries.get(id)
    const prior: MalEntry = { ...(old ?? { known: null }), title }
    const plan = planOf(
      here,
      prior,
      prior.sure !== undefined && now - prior.sure < WORD_MS,
    )
    if (plan.do === 'ask') asks.push({ id, title })
    const op = opOf(id, prior, plan)
    if (!op) {
      if (old) entries.set(id, plan.entry)
      continue
    }
    if (ops.length === AT_ONCE) {
      left++
      continue
    }
    const { touched: _touched, ...rest } = op.entry
    const entry = isOver ? rest : op.entry
    ops.push({ ...op, entry })
    entries.set(id, entry)
  }
  const { asks: _asks, left: _left, ...head } = record
  return {
    ops,
    record: {
      ...head,
      entries,
      ...(asks.length > 0 && { asks }),
      ...(left > 0 && { left }),
      ...(ops.length > 0 && { since: record.since ?? now }),
    },
  }
}

type Answer = 'done' | 'refused'

/** The record after a batch. `answers`: of each write that left, null for one
 * nobody answered. One that did not leave is as if it had never been written
 * down, and an entry that a new file changed meanwhile goes again. */
const answered = (
  record: MalRecord,
  ops: readonly Op[],
  answers: ReadonlyMap<Op, Answer | null>,
  now: number,
): MalRecord => {
  const entries = new Map(record.entries)
  let last = record.last
  for (const op of ops) {
    const { id } = op
    const answer = answers.get(op)
    if (answer === 'done') last = now
    const is = entries.get(id)
    if (answer === null || is === undefined) continue
    // She may have disconnected a service since.
    const { lost, ...rest } = is
    const { lost: _lost, ...own } = op.entry
    if (!isDeepStrictEqual(rest, own)) continue
    const entry: MalEntry = is
    const stays = lost?.filter((field) => op.prior.sent?.includes(field))
    const prior: MalEntry = {
      ...op.prior,
      ...(stays?.length && { lost: stays }),
    }
    if (answer === undefined) {
      entries.set(id, prior)
      continue
    }
    if (answer === 'refused') {
      // What is there, and what an undo puts back, is as it was.
      const { open: _open, sure: _sure, ...as } = prior
      entries.set(id, { ...as, out: 'refused' })
      continue
    }
    const { open: _open, ...settled } = entry
    if (entry.known !== null) entries.set(id, settled)
    // It is as if the Finder had never been there.
    else if (settled.held)
      entries.set(id, {
        known: null,
        held: settled.held,
        ...(settled.title && { title: settled.title }),
      })
    else entries.delete(id)
  }
  return { ...record, entries, ...(last !== undefined && { last }) }
}

/** She waits for her answer this long; the next sync goes on. */
const ANSWER_MS = 10_000

/** What a sync does with MyAnimeList, or an undo she asked for. `left`:
 * whether something still waits. */
export const sendEntries = Effect.fnUntraced(function* (
  slug: string,
  account: LeasedAccount,
  budget = BUDGET_MS,
) {
  const { service, lease, previous } = account
  const write = service.entries!
  const commit = { author: ENGINE_AUTHOR, message: `send ${ID} ${slug}` }
  const first = yield* readSends(slug)
  if (first === null) return { left: false }
  const started = yield* Clock.currentTimeMillis
  const placesNow = Effect.fnUntraced(function* (record: MalRecord) {
    return record.file === null && !record.undoing
      ? new Map<number, Place>()
      : yield* placesOf(yield* resolvePerson(slug), record.entries)
  })
  // What she has in the Finder, as of this file of hers and these services.
  let basis = basisOf(first)
  let places = yield* placesNow(first)
  const went = new Set<number>()
  const kept = new Set<number>()
  for (;;) {
    const now = yield* Clock.currentTimeMillis
    let ops: readonly Op[] = []
    let rest = false
    let isUndo = false
    if ((yield* basisNow(slug)) !== basis) {
      const record = yield* readSends(slug)
      if (record === null) return { left: false }
      basis = basisOf(record)
      places = yield* placesNow(record)
    }
    let isNew = false
    const saved = yield* saveResult(
      slug,
      account,
      { ...previous, triedAt: now },
      oneWrite(commit, () =>
        Effect.gen(function* () {
          // A file, an answer or an undo may have come since the last batch.
          const before = yield* readSends(slug)
          if (before === null) return
          isNew = basisOf(before) !== basis
          if (isNew) return
          let record: MalRecord = before
          if (record.undoing === 'asked') record = holding(record, places)
          isUndo = record.undoing !== undefined
          let next: Prepared = record.undoing
            ? undoing(record, kept)
            : { record, ops: [] }
          if (!next.record.undoing && next.record.file !== null)
            next = sendingOf(next.record, places, now, went)
          rest = (next.record.left ?? 0) > 0
          ops = next.ops
          if (!isDeepStrictEqual(before, next.record))
            yield* writeSends(slug, next.record)
        }),
      ),
    )
    // She disconnected, or connected again.
    if (!saved) return { left: false }
    if (isNew) continue
    if (ops.length === 0) break
    const answers = new Map<Op, Answer | null>()
    let failure: SourceFailure | null = null
    let isRevoked = false
    for (const op of ops) {
      // By a file that came just now she may have changed this one there, or
      // it is of a service she has just disconnected.
      if ((yield* basisNow(slug)) !== basis) break
      const answer = yield* (
        op.fields === null
          ? write.remove(slug, op.id, lease)
          : write.put(slug, op.id, op.fields, lease)
      ).pipe(
        Effect.catch((error) => {
          failure = error
          return Effect.succeed(null)
        }),
      )
      if (answer === null || answer === ACCESS_REVOKED) {
        isRevoked = failure === null
        answers.set(op, null)
        break
      }
      answers.set(op, answer)
      went.add(op.id)
      if (isUndo && answer === 'refused') kept.add(op.id)
    }
    const refused = [...answers.values()].filter((one) => one === 'refused')
    if (refused.length > 0)
      yield* Effect.logWarning(
        `connected service ${ID}: ${refused.length} title(s) refused`,
      )
    const at = yield* Clock.currentTimeMillis
    const settled = yield* saveResult(
      slug,
      account,
      { ...previous, triedAt: at },
      oneWrite(commit, () =>
        Effect.gen(function* () {
          const record = yield* readSends(slug)
          if (record)
            yield* writeSends(slug, answered(record, ops, answers, at))
        }),
      ),
    )
    if (!settled) return { left: false }
    if (failure !== null) {
      yield* failed(slug, account, 'send', failure)
      return { left: false }
    }
    if (isRevoked) return { left: false }
    if (at - started >= budget && rest) break
  }
  const now = yield* Clock.currentTimeMillis
  yield* saveResult(
    slug,
    account,
    {
      ...previous,
      syncedAt: now,
      triedAt: now,
      failure: null,
      waitUntil: null,
    },
    null,
  )
  const record = yield* readSends(slug)
  return { left: (record?.left ?? 0) > 0 || record?.undoing !== undefined }
})

/** Runs `step`, by which a service she disconnects takes what it brought out
 * of the Finder. She took none of it out: what the Finder wrote there of it
 * stays (`lost`), and only an undo takes it back. */
export const keepingSent = Effect.fnUntraced(function* <A, E, R>(
  db: Connection,
  person: Person,
  step: Effect.Effect<A, E, R>,
) {
  const { slug } = person
  const record = yield* readSends(slug)
  if (record === null) return yield* step
  const before = yield* shownOf(db, person)
  const done = yield* step
  const after = yield* shownOf(db, yield* resolvePerson(slug))
  const { shown } = db.releases()
  const isLost = (place: string) => before.is.has(place) && !after.is.has(place)
  const entries = new Map(record.entries)
  for (const [id, entry] of entries) {
    const { sent, title } = entry
    if (!sent?.length || title === undefined) continue
    const lost = sent.filter(
      (field) =>
        entry.lost?.includes(field) ||
        isLost(`${PLACE_OF[field]} ${shown(title)}`),
    )
    if (lost.length > 0) entries.set(id, { ...entry, lost })
  }
  yield* writeSends(slug, {
    ...record,
    forgot: (record.forgot ?? 0) + 1,
    entries,
  })
  return done
})
const PLACE_OF = {
  score: 'rated',
  status: 'state',
  progress: 'watched',
} as const

// Her file

const KEY = /^mal:(\d+)$/

/** What a file of her list says, as it comes in, inside its write. */
export const noteFile = Effect.fnUntraced(function* (
  db: Connection,
  slug: string,
  entries: readonly ServiceEntry[],
  matches: readonly Match[],
) {
  // With none of them it says nothing of her list.
  if (entries.length === 0) return
  const { is } = yield* shownOf(db, yield* resolvePerson(slug))
  const { shown } = db.releases()
  const old = yield* readSends(slug)
  const next = new Map<number, MalEntry>()
  const adult = new Set<number>()
  entries.forEach((entry, at) => {
    const id = Number(KEY.exec(entry.key)?.[1])
    const match = matches[at]!
    if (match.kind === 'adult') {
      adult.add(id)
      return
    }
    const placed = match.placed?.title
    const title = placed === undefined ? undefined : shown(placed)
    const score = is.get(`rated ${title}`)
    const state = is.get(`state ${title}`)
    const file: MalFields = {
      status: entry.state ?? 'watching',
      progress: entry.watched.length,
      score: entry.rating ?? 0,
    }
    const { rewatching: _was, ...noted } = withFile(
      old?.entries.get(id),
      file,
      title === undefined
        ? undefined
        : {
            score: typeof score === 'number' ? score : 0,
            state: isStateHere(state) ? state : null,
          },
    )!
    next.set(id, {
      ...noted,
      ...(title !== undefined && { title }),
      ...(entry.rewatching && { rewatching: true as const }),
    })
  })
  for (const [id, entry] of old?.entries ?? []) {
    if (next.has(id) || adult.has(id)) continue
    const kept = withFile(entry, null, undefined)
    if (kept) next.set(id, kept)
  }
  const { asks: _asks, left: _left, ...head } = old ?? { file: null }
  yield* writeSends(slug, {
    ...head,
    file: yield* Clock.currentTimeMillis,
    entries: next,
  })
})

/** Tells the app, once a file is in, that there is something to send. */
export const wakeAfterFile = Effect.fnUntraced(function* (slug: string) {
  if (!(yield* InImportPreview)) (yield* ServiceWake)?.([slug], 'session')
})

// What she sees and answers

export interface EntrySends {
  /** It waits for a file of her list before the first send. */
  readonly needsFile: boolean
  readonly last: number | null
  /** How many entries go in the next syncs. */
  readonly left: number
  /** The titles that may already be there: she says whether to create them. */
  readonly asks: readonly {
    readonly id: number
    readonly title: string
    readonly name: string
    readonly year: number | null
  }[]
}

/** What the Finder sent and what waits for her, for the service's screen. */
export const sendsOf = Effect.fnUntraced(function* (slug: string) {
  const record = yield* readSends(slug)
  const asks = record?.asks ?? []
  const names = new Map(
    asks.length === 0
      ? []
      : (yield* (yield* Sqlite).read((db) =>
          db.all(
            `SELECT id, coalesce(titulo_br, titulo) AS titulo, ano FROM filmes
             WHERE id IN (SELECT value FROM json_each(?))`,
            JSON.stringify(asks.map(({ title }) => title)),
          ),
        )).map((row) => [text(row, 'id'), row] as const),
  )
  return {
    needsFile: (record?.file ?? null) === null,
    last: record?.last ?? null,
    left: record?.left ?? 0,
    asks: asks.flatMap(({ id, title }) => {
      const row = names.get(title)
      return row
        ? [
            {
              id,
              title,
              name: text(row, 'titulo'),
              year: numOrNull(row, 'ano'),
            },
          ]
        : []
    }),
  } satisfies EntrySends
})

/** The same as `undoOf` (`service-undo.ts`), of what is sent entry by entry. */
export const undoOfSends = Effect.fnUntraced(function* (slug: string) {
  const record = yield* readSends(slug)
  if (record === null) return null
  const until = untilOf(record)
  const changes = [...record.entries.values()].filter(
    ({ touched }) => touched?.length,
  ).length
  const running = record.undoing !== undefined
  const stayed = record.stayed ?? 0
  if (!running && until !== null && (yield* Clock.currentTimeMillis) >= until)
    return null
  if (changes === 0 && !running && stayed === 0) return null
  return { until: until ?? 0, changes, checks: false, running, stayed }
})

const mine = Effect.fnUntraced(function* (input: { readonly person: string }) {
  yield* ownSignIn
  const person = yield* resolvePerson(input.person)
  return {
    person,
    child: childAgeOn(person.birthYear, (yield* Run).today) !== null,
  }
})

/** Her answer about the titles that may already be on her list: `create`
 * them there, or leave them out until a file has them. With no `ids`, all. */
export const answerSends = Effect.fnUntraced(function* (input: {
  readonly person: string
  readonly create: boolean
  readonly ids?: readonly number[] | undefined
}) {
  const { person, child } = yield* mine(input)
  if (child) return { status: 'child' as const, answered: 0 }
  const { slug } = person
  const now = yield* Clock.currentTimeMillis
  const answered = yield* (yield* DataStore).transaction(
    { author: ENGINE_AUTHOR, message: `answer ${ID} ${slug}` },
    () =>
      Effect.gen(function* () {
        const record = yield* readSends(slug)
        const said = (record?.asks ?? []).filter(
          ({ id }) => input.ids?.includes(id) ?? true,
        )
        if (!record || said.length === 0) return 0
        const entries = new Map(record.entries)
        for (const { id, title } of said) {
          const { out: _out, ...entry } = entries.get(id) ?? { known: null }
          entries.set(id, {
            ...entry,
            title,
            ...(input.create ? { sure: now } : { out: 'left' as const }),
          })
        }
        const { asks, ...rest } = record
        const left = asks!.filter((one) => !said.includes(one))
        yield* writeSends(slug, {
          ...rest,
          entries,
          ...(left.length > 0 && { asks: left }),
        })
        return said.length
      }),
  )
  if (answered > 0 && input.create) (yield* ServiceWake)?.([slug], 'session')
  return { status: 'answered' as const, answered }
})

/** Undoes all that was sent entry by entry. What does not end while she waits
 * goes on in the next syncs. */
export const undoSends = Effect.fnUntraced(function* (
  slug: string,
  service: LiveService,
) {
  const before = yield* (yield* DataStore).transaction(
    { author: ENGINE_AUTHOR, message: `undo ${ID} ${slug}` },
    () =>
      Effect.gen(function* () {
        const undo = yield* undoOfSends(slug)
        const record = yield* readSends(slug)
        if (!record || !undo || (undo.changes === 0 && !undo.running))
          return null
        if (!record.undoing) {
          const { stayed: _stayed, ...rest } = record
          yield* writeSends(slug, { ...rest, undoing: 'asked' })
        }
        return undo
      }),
  )
  if (before === null) return { status: 'nothing' as const }
  const now = yield* Clock.currentTimeMillis
  const held = yield* claim(slug, service, now, true).pipe(
    // The next sync goes on with it.
    Effect.catchTag('SourceFailure', (failure) =>
      Effect.as(logServiceFailure(ID, 'send', failure), null),
    ),
  )
  if (held === null || held === 'busy') {
    // The run that has it may be past the point where it would see this.
    if (held === 'busy') (yield* ServiceWake)?.([slug], 'session')
    return { status: 'running' as const }
  }
  const { left: more } = yield* sendEntries(slug, held, ANSWER_MS)
  if (more) (yield* ServiceWake)?.([slug], 'session')
  const after = yield* undoOfSends(slug)
  if (after?.running) return { status: 'running' as const }
  const left = after?.stayed ?? 0
  return {
    status: 'undone' as const,
    undone: Math.max(0, before.changes - left),
    left,
  }
}, Effect.scoped)
