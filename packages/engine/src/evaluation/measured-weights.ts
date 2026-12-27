import { closeSync, openSync, writeFileSync, writeSync } from 'node:fs'
import { join } from 'node:path'
import { Effect } from 'effect'
import { contribution, LAB, type LabReason } from '../evidence/ruler.ts'
import { prepareSelection } from '../recommendation/candidates.ts'
import { signalOrders } from '../recommendation/ranking.ts'
import { Environment } from '../runtime/EngineError.ts'
import { num } from '../sqlite/row.ts'
import { Sqlite } from '../sqlite/Sqlite.ts'
import { onTheCut, prepareOffline } from './evaluate.ts'
import { prepareSample, readSample } from './movielens.ts'

// #3828: every reason of each MovieLens person, with the numbers behind it, and today's score of every film. The
// weights are fitted and checked on this file, outside the engine. The rule is on the ticket.

export interface DumpRequest {
  readonly seed: number
  readonly out: string
  /** Only the first people, to try it. */
  readonly limit?: number
  readonly onProgress?: (message: string) => void
}

const STRENGTHS = ['weak', 'moderate', 'strong']

/** `kind` of a content reason: series 0, cast 1, series of TMDB 2; a node adds 4. */
const kindOf = (r: LabReason & { kind: 'seed' | 'node' }): number =>
  (r.tmdb ? 2 : r.link.startsWith('series') ? 0 : 1) +
  (r.kind === 'node' ? 4 : 0)

const columnsOf = (
  reasons: ReadonlyArray<LabReason>,
  at: Map<string, number>,
) => {
  const links = new Map<string, number>()
  const facts = new Map<string, number>()
  const seeds: number[] = []
  const id = (map: Map<string, number>, key: string) => {
    const known = map.get(key)
    if (known !== undefined) return known
    map.set(key, map.size)
    return map.size - 1
  }
  const content = reasons.filter(
    (r): r is LabReason & { kind: 'seed' | 'node' } =>
      (r.kind === 'seed' || r.kind === 'node') && at.has(r.film),
  )
  const c = content.length
  const cFilm = new Uint16Array(c)
  const cKind = new Uint8Array(c)
  const cFlags = new Uint8Array(c)
  const cStrength = new Uint8Array(c)
  const cLink = new Uint32Array(c)
  const cSeed = new Uint32Array(c)
  for (const [i, r] of content.entries()) {
    cFilm[i] = at.get(r.film)!
    cKind[i] = kindOf(r)
    cFlags[i] = (r.supporting ? 1 : 0) + (r.shares ? 0 : 2)
    cStrength[i] = STRENGTHS.indexOf(r.strength)
    cLink[i] = id(links, r.link)
    // A node keeps how many high Notas it has in the place of the Nota.
    if (r.kind === 'node') cSeed[i] = r.high
    else {
      const before = facts.size
      cSeed[i] = id(facts, r.fact)
      if (facts.size > before) seeds.push(r.p, r.decay, r.direction)
    }
  }
  const rows = (kind: LabReason['kind'], read: (r: never) => number[]) =>
    new Float64Array(
      reasons
        .filter((r) => r.kind === kind && at.has(r.film))
        .flatMap((r) => [
          at.get(r.film)!,
          STRENGTHS.indexOf(r.strength),
          ...read(r as never),
        ]),
    )
  return {
    cFilm,
    cKind,
    cFlags,
    cStrength,
    cLink,
    cSeed,
    seeds: new Float64Array(seeds),
    neighbors: rows('neighbor', (r: LabReason & { kind: 'neighbor' }) => [
      r.p,
      r.decay,
      r.lift,
      r.base,
    ]),
    taste: rows('taste', (r: LabReason & { kind: 'taste' }) => [
      r.tilt,
      r.freshness,
      r.raters,
      r.spread,
      r.overlap,
    ]),
    tmdb: rows('tmdb', (r: LabReason & { kind: 'tmdb' }) => [r.decay]),
  }
}

export const dumpReasons = (request: DumpRequest) =>
  Effect.gen(function* () {
    const env = yield* Environment
    const folder = join(yield* env.path('catalog'), 'ml-32m')
    const manifest = yield* env.path('versions')
    const say = request.onProgress ?? (() => undefined)
    const progress = (_: number, message: string) =>
      Effect.sync(() => say(message))
    return yield* (yield* Sqlite).read(
      (db) =>
        Effect.gen(function* () {
          yield* db.exec('BEGIN')
          const sample = yield* readSample(
            folder,
            manifest,
            request.seed,
            progress,
          )
          const people = sample!.measured
          yield* prepareOffline(db, [], people)
          yield* prepareSample(db, folder, sample!, progress)
          const drawn = num(
            (yield* db.get('SELECT count(*) AS n FROM usuarios_sorteados'))!,
            'n',
          )
          const selection = yield* prepareSelection(db, env.weights)
          const films = [...selection.films.values()]
          const at = new Map(films.map(({ id }, i) => [id, i]))
          const file = openSync(`${request.out}.bin`, 'w')
          let offset = 0
          const index: unknown[] = []
          for (const [n, person] of people.slice(0, request.limit).entries()) {
            const reasons: LabReason[] = []
            LAB.sink = (reason) => reasons.push(reason)
            const { whole } = yield* onTheCut(
              person,
              env.weights,
              (attendees) =>
                signalOrders(db, { attendees, count: 50, selection }),
            )
            LAB.sink = null
            const f = films.length
            const score = new Float64Array(f)
            const band = new Uint8Array(f)
            const bonus = new Float64Array(f)
            const seen = new Uint8Array(f)
            const order = new Uint16Array(whole.length)
            for (const [i, film] of whole.entries()) {
              const id = at.get(film.id)!
              order[i] = id
              band[id] = Number(film.key[0])
              score[id] = -(film.key[1] as readonly number[])[0]!
              seen[id] = film.evidence.some((e) => e.seen) ? 1 : 0
              bonus[id] = film.lines.reduce(
                (sum, e) => sum + contribution(e, env.weights),
                0,
              )
            }
            const columns = {
              score,
              band,
              bonus,
              seen,
              order,
              ...columnsOf(reasons, at),
            }
            const arrays: Record<string, readonly [string, number, number]> = {}
            for (const [name, array] of Object.entries(columns)) {
              const bytes = Buffer.from(
                array.buffer,
                array.byteOffset,
                array.byteLength,
              )
              const padded = Buffer.alloc((bytes.length + 7) & ~7)
              bytes.copy(padded)
              arrays[name] = [array.constructor.name, offset, array.length]
              writeSync(file, padded)
              offset += padded.length
            }
            index.push({
              user: person.person,
              targets: [...person.targets].flatMap((id) => at.get(id) ?? []),
              allTargets: person.targets.size,
              heldOut: [...person.heldOutRatings].flatMap(([id, rating]) => {
                const film = at.get(id)
                return film === undefined ? [] : [[film, rating]]
              }),
              arrays,
            })
            if (n % 10 === 9)
              say(
                `dump ${n + 1}/${people.length} ${Math.round(offset / 1e6)}MB`,
              )
          }
          closeSync(file)
          writeFileSync(
            `${request.out}.json`,
            JSON.stringify({
              seed: request.seed,
              drawn,
              films: films.map(({ id, votes }) => [id, votes]),
              people: index,
            }),
          )
          return { seed: request.seed, people: index.length, bytes: offset }
        }),
      { temporary: true },
    )
  })
