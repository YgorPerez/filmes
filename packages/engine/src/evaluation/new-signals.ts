import { Effect } from 'effect'
import { join } from 'node:path'
import { compareTuple } from '../compat/text.ts'
import type { ContentLink } from '../evidence/ruler.ts'
import {
  prepareSelection,
  type Candidate,
} from '../recommendation/candidates.ts'
import { similarOrder } from '../recommendation/constraints/index.ts'
import {
  addedOrders,
  type AddedLinks,
  type MeasuredFilm,
} from '../recommendation/ranking.ts'
import { pairValue } from '../recommendation/similarity.ts'
import { IMDB_RATING_TABLE } from '../recommendation/signals/index.ts'
import { Environment } from '../runtime/EngineError.ts'
import { LINK_PREDICATE, num, text } from '../sqlite/row.ts'
import { Sqlite, type Connection } from '../sqlite/Sqlite.ts'
import { onTheCut, prepareOffline } from './evaluate.ts'
import { type MeasuredPerson, prepareSample, readSample } from './movielens.ts'

// #3824: each new link added to today's engine, in taste and in Parecidos, person by person. The rule is on the ticket.

export interface NewSignalsRequest {
  readonly seed: number
  readonly taste: ReadonlyArray<AddedLinks>
  readonly similar: ReadonlyArray<AddedLinks>
  readonly onProgress?: (message: string) => void
}

const REFERENCES = 5
const SHOWN = 24

const gainAt = (place: number): number => 1 / Math.log2(place + 1)

/** A person's values by variant; -1 is today's engine. */
type Values = Map<number, Record<string, number | null>>

const isNew = (e: MeasuredFilm['evidence'][number], links: AddedLinks) =>
  links.some(([link]) => e.link?.startsWith(`${link}:`) === true)

const backed = (film: MeasuredFilm, without: AddedLinks): boolean =>
  [...film.lines, ...film.evidence].some(
    (e) =>
      e.shown &&
      e.kind !== 'guess' &&
      (e.strength === 'strong' || e.strength === 'moderate') &&
      !(e.factId ?? '').startsWith(`${IMDB_RATING_TABLE}:`) &&
      !isNew(e, without),
  )

const tasteValues = (
  person: MeasuredPerson,
  order: ReadonlyArray<MeasuredFilm>,
  added: AddedLinks,
) => {
  let place = 0
  let ideal = 0
  let unseen = 0
  let found = 0
  let high = 0
  for (const [i, film] of order.entries()) {
    if (!film.evidence.some((e) => e.seen)) unseen += 1
    if (!person.targets.has(film.id)) continue
    high += 1
    place += gainAt(unseen)
    ideal += gainAt(high)
    if (i < 50) found += 1
  }
  const top = order.slice(0, 5)
  const share = (without: AddedLinks) =>
    top.filter((film) => backed(film, without)).length / top.length
  return {
    place: high ? place / ideal : null,
    recall50: person.targets.size ? found / person.targets.size : null,
    coverageWithLine: top.length ? share([]) : null,
    coverageWithoutLine: top.length ? share(added) : null,
  }
}

/** A fixed hash (FNV-1a), to draw each person's references. */
const hash = (value: string): number => {
  let h = 0x811c9dc5
  for (let i = 0; i < value.length; i++)
    h = Math.imul(h ^ value.charCodeAt(i), 0x01000193) >>> 0
  return h
}

/** For each film to find, the film she did not rate with the closest number of votes, each used once. */
const sameFame = (
  person: MeasuredPerson,
  popular: ReadonlyArray<string>,
  rankOf: ReadonlyMap<string, number>,
  films: ReadonlyMap<string, Candidate>,
  targets: ReadonlyArray<string>,
) => {
  const used = new Set([
    ...person.heldOut,
    ...person.training.map(([, , film]) => film),
  ])
  return targets.map((film) => {
    const at = rankOf.get(film)!
    const votes = Math.log(films.get(film)!.votes)
    let [up, down] = [at - 1, at + 1]
    while (up >= 0 && used.has(popular[up]!)) up -= 1
    while (down < popular.length && used.has(popular[down]!)) down += 1
    const far = (i: number) =>
      i < 0 || i >= popular.length
        ? Infinity
        : Math.abs(Math.log(films.get(popular[i]!)!.votes) - votes)
    const control = popular[far(up) <= far(down) ? up : down]!
    used.add(control)
    return [film, control] as const
  })
}

const LINKS = (variants: ReadonlyArray<AddedLinks>): ContentLink[] => [
  ...new Set(variants.flatMap((v) => v.map(([link]) => link))),
]

/** What a link's films share: the cosine of their entities by rarity, times the rarest shared one's rarity, 0 to 1. */
const shareReader = (db: Connection, link: ContentLink) =>
  Effect.gen(function* () {
    const ofFilm = new Map<string, string[]>()
    const filmsOf = new Map<string, string[]>()
    for (const row of yield* db.all(
      'SELECT DISTINCT filme_id, entidade_id FROM arestas WHERE predicado = ? ORDER BY filme_id, entidade_id',
      LINK_PREDICATE[link],
    )) {
      const film = text(row, 'filme_id')
      const entity = text(row, 'entidade_id')
      const entities = ofFilm.get(film)
      if (entities) entities.push(entity)
      else ofFilm.set(film, [entity])
      const films = filmsOf.get(entity)
      if (films) films.push(film)
      else filmsOf.set(entity, [film])
    }
    const total = ofFilm.size
    const top = Math.log(total)
    const rarity = (entity: string) =>
      Math.log(total / filmsOf.get(entity)!.length)
    const norm = (film: string) =>
      Math.sqrt(ofFilm.get(film)!.reduce((sum, e) => sum + rarity(e) ** 2, 0))
    return (reference: string): ReadonlyMap<string, number> => {
      const shared = new Map<string, readonly [number, number]>()
      for (const entity of ofFilm.get(reference) ?? []) {
        const r = rarity(entity)
        for (const film of filmsOf.get(entity)!) {
          const [dot, rarest] = shared.get(film) ?? [0, 0]
          shared.set(film, [dot + r * r, Math.max(rarest, r)])
        }
      }
      const own = shared.size ? norm(reference) : 1
      return new Map(
        [...shared].map(([film, [dot, rarest]]) => [
          film,
          dot ? ((dot / (own * norm(film))) * rarest) / top : 0,
        ]),
      )
    }
  })

const measureTaste = (
  db: Connection,
  sample: ReadonlyArray<MeasuredPerson>,
  variants: ReadonlyArray<AddedLinks>,
  say: (message: string) => void,
) =>
  Effect.gen(function* () {
    const env = yield* Environment
    const selection = yield* prepareSelection(db, env.weights)
    const values: Values[] = []
    const spokenOf = variants.map(() => 0)
    for (const [n, person] of sample.entries()) {
      const mine: Values = new Map()
      yield* onTheCut(person, env.weights, (attendees) =>
        addedOrders(
          db,
          { attendees, count: 50, selection },
          variants,
          (at, order, spoken) =>
            Effect.sync(() => {
              const added = at < 0 ? [] : (variants[at] ?? [])
              mine.set(at, tasteValues(person, order, added))
              if ([...person.heldOutRatings.keys()].some((f) => spoken.has(f)))
                spokenOf[at]! += 1
            }),
        ),
      )
      values.push(mine)
      if (n % 10 === 9) say(`taste ${n + 1}/${sample.length}`)
    }
    return { values, spokenOf }
  })

const measureSimilar = (
  db: Connection,
  sample: ReadonlyArray<MeasuredPerson>,
  variants: ReadonlyArray<AddedLinks>,
  say: (message: string) => void,
) =>
  Effect.gen(function* () {
    const env = yield* Environment
    const { films, popular } = yield* prepareSelection(db, env.weights)
    const rankOf = new Map(popular.map((id, i) => [id, i]))
    const links = LINKS(variants)
    const shares = new Map<
      ContentLink,
      Effect.Success<ReturnType<typeof shareReader>>
    >()
    for (const link of links) shares.set(link, yield* shareReader(db, link))
    const known = new Set(
      (yield* db.all("SELECT id FROM filmes WHERE kind = 'film'")).map((row) =>
        text(row, 'id'),
      ),
    )
    const byReference = new Map<string, number[]>()
    const found = sample.map((person, n) => {
      const targets = [...person.targets].filter((id) => films.has(id)).sort()
      if (targets.length === 0) return null
      const references = person.training
        .filter(([, , film, rating]) => rating >= 4 && known.has(film))
        .map(([, , film]) => film)
        .sort((a, b) =>
          compareTuple(
            [hash(`${person.person} ${a}`), a],
            [hash(`${person.person} ${b}`), b],
          ),
        )
        .slice(0, REFERENCES)
      for (const film of references) {
        const people = byReference.get(film) ?? []
        people.push(n)
        byReference.set(film, people)
      }
      return sameFame(person, popular, rankOf, films, targets)
    })
    const sums = sample.map(
      () =>
        new Map<
          number,
          { place: number; recall24: number; pairs: number; n: number }
        >(),
    )
    const spokenOf = variants.map(() => new Set<number>())
    let done = 0
    for (const [reference, people] of byReference) {
      const { pairs, ordered } = yield* similarOrder(
        db,
        [reference],
        env.weights,
        films,
      )
      const today = new Map(
        ordered.map((id) => [
          id,
          pairValue(pairs.get(reference)!.get(id)!, env.weights.similar.weight),
        ]),
      )
      const shared = new Map(
        links.map((link) => [link, shares.get(link)!(reference)]),
      )
      for (const at of [-1, ...variants.keys()]) {
        const variant = at < 0 ? [] : variants[at]!
        const value = new Map(
          [...today].map(([id, v]) => [
            id,
            variant.reduce(
              (sum, [link, weight]) =>
                sum + weight * (shared.get(link)!.get(id) ?? 0),
              v,
            ),
          ]),
        )
        const order =
          at < 0
            ? ordered
            : [...ordered].sort(
                (a, b) =>
                  value.get(b)! - value.get(a)! ||
                  films.get(b)!.votes - films.get(a)!.votes ||
                  (a < b ? -1 : 1),
              )
        const placeOf = new Map(order.map((id, i) => [id, i + 1]))
        for (const n of people) {
          const matched = found[n]!
          let place = 0
          let ideal = 0
          let shown = 0
          let won = 0
          for (const [i, [film, control]] of matched.entries()) {
            const at = placeOf.get(film) ?? Infinity
            const other = placeOf.get(control) ?? Infinity
            if (at !== Infinity) place += gainAt(at)
            ideal += gainAt(i + 1)
            if (at <= SHOWN) shown += 1
            won += at < other ? 1 : at === other ? 0.5 : 0
          }
          const sum = sums[n]!.get(at) ?? {
            place: 0,
            recall24: 0,
            pairs: 0,
            n: 0,
          }
          sum.place += place / ideal
          sum.recall24 += shown / matched.length
          sum.pairs += won / matched.length
          sum.n += 1
          sums[n]!.set(at, sum)
          if (
            at >= 0 &&
            matched.some(([film]) =>
              variant.some(([link]) => shared.get(link)!.has(film)),
            )
          )
            spokenOf[at]!.add(n)
        }
      }
      done += 1
      if (done % 50 === 0) say(`similar ${done}/${byReference.size}`)
      yield* Effect.yieldNow
    }
    const values: Values[] = sums.map(
      (byVariant) =>
        new Map(
          [...byVariant].map(([at, { place, recall24, pairs, n }]) => [
            at,
            { place: place / n, recall24: recall24 / n, pairs: pairs / n },
          ]),
        ),
    )
    return { values, spokenOf: spokenOf.map((s) => s.size) }
  })

const changeOf = (differences: ReadonlyArray<number>) => {
  const n = differences.length
  const mean = differences.reduce((a, b) => a + b, 0) / n
  const variance =
    differences.reduce((sum, d) => sum + (d - mean) ** 2, 0) / (n - 1)
  return { change: mean, margin: 1.96 * Math.sqrt(variance / n), n }
}

const summary = (
  variants: ReadonlyArray<AddedLinks>,
  { values, spokenOf }: { values: Values[]; spokenOf: number[] },
) => {
  const today = values.flatMap((v) => (v.has(-1) ? [v.get(-1)!] : []))
  const names = Object.keys(today[0] ?? {})
  const numbers = (name: string) =>
    today.flatMap((v) => (v[name] == null ? [] : [v[name]]))
  return {
    today: Object.fromEntries(
      names.map((name) => {
        const all = numbers(name)
        return [name, all.reduce((a, b) => a + b, 0) / all.length]
      }),
    ),
    variants: variants.map((variant, at) => ({
      variant,
      people: spokenOf[at],
      changes: Object.fromEntries(
        names.map((name) => [
          name,
          changeOf(
            values.flatMap((v) => {
              const [a, b] = [v.get(at)?.[name], v.get(-1)?.[name]]
              return a == null || b == null ? [] : [a - b]
            }),
          ),
        ]),
      ),
    })),
    people: values.map((v) => [...v]),
  }
}

export const newSignals = (request: NewSignalsRequest) =>
  Effect.gen(function* () {
    const env = yield* Environment
    const sqlite = yield* Sqlite
    const folder = join(yield* env.path('catalog'), 'ml-32m')
    const manifest = yield* env.path('versions')
    const say = request.onProgress ?? (() => undefined)
    const progress = (_: number, message: string) =>
      Effect.sync(() => say(message))
    return yield* sqlite.read(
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
          say(`${people.length} people of ${drawn}`)
          const similar = request.similar.length
            ? summary(
                request.similar,
                yield* measureSimilar(db, people, request.similar, say),
              )
            : null
          const taste = request.taste.length
            ? summary(
                request.taste,
                yield* measureTaste(db, people, request.taste, say),
              )
            : null
          return { seed: request.seed, users: drawn, taste, similar }
        }),
      { temporary: true },
    )
  })
