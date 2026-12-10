// The Dica [tip] (#1179, map #1173): one film for one Pessoa outside a
// Session. It is the Recomendação with her alone as Presente and `unseen`
// on, as a Prateleira is (her Vetos hold), with what she asked: films or
// Séries de TV, one Clima (it pulls the order and, when it has films of its
// own, keeps only those) and where to watch, by the Só o que temos rule
// (`only_ours`): some services, or a Casa's Serviços with its Coleção.
//
// One film is drawn among the first `TIP_POOL` positions as Surpreenda-me
// draws (`sessions/surprise.ts`): position k weighs 1/k. The draw is seeded
// by her slug, Hoje and the films already drawn (`after`), never by the
// clock: the same question gives the same film on the same day, "Outra"
// (with the drawn film added to `after`) never repeats one, and nothing is
// written: no Session, no Fato.

import { createHash } from 'node:crypto'
import { Effect } from 'effect'
import { visible } from '../households/households.ts'
import { resolvePerson } from '../people/people.ts'
import type { EngineServices } from '../runtime/Engine.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import { Run } from '../runtime/Run.ts'
import { Sqlite, type SqliteError } from '../sqlite/Sqlite.ts'
import type { TitleKind } from './candidates.ts'
import { readConstraints } from './constraints/index.ts'
import type { ConstraintRequest } from './constraints/index.ts'
import { resolveMoods } from './moods.ts'
import { filmReason, type FilmReason } from './reason.ts'
import { soloReasonTitle } from './reason-title.ts'
import { rank, type RecommendedFilm } from './recommend.ts'

/** How many of the first positions the draw is among. */
export const TIP_POOL = 12

export interface TipRequest {
  /** Slug, name or nickname, or "dono". */
  readonly person: string
  /** Films when absent. */
  readonly kind?: TitleKind
  /** One Clima's name; none is "tanto faz". */
  readonly mood?: string
  /** The services (TMDB provider ids) the film must be on. */
  readonly services?: ReadonlyArray<number>
  /** A Casa (slug) she is in: its Serviços and its Coleção, in place of
   * `services`. */
  readonly household?: string
  /** The films already drawn in this visit, in any order. */
  readonly after?: ReadonlyArray<string>
}

export interface Tip {
  /** Her slug. */
  readonly person: string
  /** The day the draw is of. */
  readonly date: string
  /** The drawn film as the Recomendação gives it; null when nothing
   * passed, or "Outra" drew them all. */
  readonly film: RecommendedFilm | null
  /** The film's Motivo, or null when no line of hers reads as one. */
  readonly reason: FilmReason | null
  /** The Motivo as its title says it to her (#1348): "Porque você gosta
   * de X" only when her line for it lets it, else the link alone
   * ("Dirigido por X"); null with no Motivo. */
  readonly reasonTitle: string | null
  /** How many films "Outra" may still draw after this one. */
  readonly left: number
  readonly warnings: ReadonlyArray<string>
}

type TipEffect<A> = Effect.Effect<
  A,
  EngineError | SqliteError,
  EngineServices | Run
>

/** A uniform in [0, 1) from 48 bits of the key's SHA-256. */
const uniform = (key: string): number =>
  createHash('sha256').update(key).digest().readUIntBE(0, 6) / 2 ** 48

/** The film of `films` (each at its position) drawn at `u` in [0, 1),
 * position k weighing 1/k. */
const pick = (
  films: ReadonlyArray<RecommendedFilm>,
  u: number,
): RecommendedFilm => {
  const total = films.reduce((sum, film) => sum + 1 / film.position, 0)
  let edge = u * total
  for (const film of films) {
    edge -= 1 / film.position
    if (edge < 0) return film
  }
  return films.at(-1)!
}

/** Where to watch, as Só o que temos takes it. */
const where = (
  request: TipRequest,
  person: string,
): TipEffect<Pick<ConstraintRequest, 'onlyOurs'>> =>
  Effect.gen(function* () {
    const services = request.services ?? []
    if (request.household === undefined)
      return services.length === 0 ? {} : { onlyOurs: { services } }
    if (services.length > 0)
      return yield* engineError(
        'invalid_usage',
        'a Dica é nos Serviços de uma Casa ou em `services`, não nos dois',
      )
    const dono = yield* resolvePerson('dono')
    const household = yield* visible(request.household, dono)
    if (!household.members.includes(person))
      return yield* engineError(
        'unknown_household',
        `nenhuma Casa '${request.household}'`,
      )
    return {
      onlyOurs: { services: household.services, household: household.slug },
    }
  })

/** The Clima asked: it pulls the order, and one with films of its own
 * keeps only them (a Clima of popularity takes nothing out). */
const moodOf = (name: string | undefined) =>
  Effect.gen(function* () {
    if (name === undefined) return { request: {}, moods: [] as string[] }
    const { moods, warnings } = yield* resolveMoods([name])
    const mood = moods[0]
    if (mood === undefined)
      return yield* engineError('invalid_usage', warnings[0] ?? name)
    return {
      request: mood.popularity === null ? { onlyMoods: [mood.name] } : {},
      moods: [mood.name],
    }
  })

/** The first `TIP_POOL` films of her Recomendação for what she asked. */
const pool = (
  request: TipRequest,
  person: string,
): TipEffect<ReadonlyArray<RecommendedFilm>> =>
  Effect.gen(function* () {
    const mood = yield* moodOf(request.mood)
    const constraints = yield* readConstraints({
      ...mood.request,
      ...(yield* where(request, person)),
      unseen: true,
    })
    const out = yield* (yield* Sqlite).read((db) =>
      rank(db, {
        attendees: [person],
        count: TIP_POOL,
        constraints,
        moods: mood.moods,
        ...(request.kind !== undefined && { kind: request.kind }),
      }),
    )
    return out.films
  })

/** One film for her, drawn among the first of her Recomendação without
 * the films of `after`. */
export const tip = (request: TipRequest): TipEffect<Tip> =>
  Effect.gen(function* () {
    const { slug } = yield* resolvePerson(request.person)
    const run = yield* Run
    const drawn = new Set(request.after ?? [])
    const films = (yield* pool(request, slug)).filter((f) => !drawn.has(f.id))
    const seed = [slug, run.today, ...[...drawn].sort()].join('\u0000')
    const film = films.length === 0 ? null : pick(films, uniform(seed))
    const reason = film === null ? null : filmReason(film.evidence)
    return {
      person: slug,
      date: run.today,
      film,
      reason,
      reasonTitle:
        reason === null || film === null
          ? null
          : soloReasonTitle(
              reason,
              (film.evidence[slug] ?? []).map((line) => ({
                ...line,
                against: line.contribution < 0,
              })),
            ),
      left: Math.max(films.length - 1, 0),
      warnings: [...new Set(yield* run.warnings)],
    }
  })
