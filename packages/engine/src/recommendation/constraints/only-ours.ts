// Só o que temos [only_ours] (#496): only a film the group can watch on one
// of its services stays. A film passes when TMDB's Brazilian offers
// (`results.BR`, JustWatch's data) have one of the services as a
// subscription (`flatrate`), free or with ads; rent and buy do not count.
// A film TMDB does not know, one with no Brazilian offer and one past the
// Restrição's own reach (`[watch_providers] reach`, wider than
// `on_demand_reach`: the answers are cheap and cached) cannot be confirmed
// and are out. Without the TMDB key the Restrição does not apply, with a
// warning. A refazer keeps the services the version stored (`inherit`)
// unless it names others; `services: []` turns it off. With no `services`
// ("só o que temos" read with no Casa yet), the caller has the Casa's to
// put in: alone, it asks for nothing new. It never relaxes.
//
// With a Casa (`household`, #656), a film in its Coleção passes too, with
// the line "na coleção da Casa" and no TMDB asked; with no services, only
// the Coleção stays, and the TMDB key is not needed. A Session from a Casa
// fills it in (`sessions/household-collection.ts`).

import { Effect } from 'effect'
import { makeEvidence } from '../../evidence/Evidence.ts'
import { guessStrength } from '../../evidence/ruler.ts'
import { readCollection } from '../../households/collection-file.ts'
import { Environment } from '../../runtime/Environment.ts'
import { engineError } from '../../runtime/EngineError.ts'
import { Run } from '../../runtime/Run.ts'
import { Tmdb } from '../../sources/Tmdb.ts'
import {
  sameServiceIds,
  type WatchProviders,
} from '../../sources/WatchProviders.ts'
import {
  drop,
  pass,
  type Constraint,
  type ConstraintModule,
  type StoredConstraint,
  type Verdict,
} from '../constraints.ts'

export interface OnlyOursRequest {
  /** The services (TMDB provider ids) the group has; empty turns off the
   * one a refazer would bring, and none left out means "the Casa's", for
   * the caller to fill in. */
  readonly onlyOurs?: {
    readonly services?: ReadonlyArray<number>
    /** The Casa (slug) whose Coleção counts too (#656). */
    readonly household?: string
  }
}

/** The Cartaz's top and the Leitura do pedido say this. */
export const ONLY_OURS_LABEL = 'só no que vocês têm'

const WITHOUT_KEY =
  'Só o que temos não vale nesta Recomendação: sem a chave do TMDB (FILMES_TMDB_CHAVE), não há como saber onde cada filme está.'

/** Whether one of `services` offers the film to watch without paying for
 * it alone: by subscription, free or with ads. */
const onOurs = (
  offers: WatchProviders | null,
  services: ReadonlySet<number>,
): boolean =>
  offers !== null &&
  [...offers.flatrate, ...offers.free, ...offers.ads].some((offer) =>
    services.has(offer.id),
  )

/** The line of a film the Casa owns (#656): no Fato, no utility. The
 * Session keeps it with the film for the Cartaz (`sessions/open.ts`). */
export const IN_COLLECTION = 'na coleção da Casa'

const inCollection = (filmId: string) =>
  makeEvidence({
    person: null,
    filmId,
    text: IN_COLLECTION,
    source: null,
    date: null,
    strength: guessStrength(),
    kind: 'guess',
    factId: null,
    base: 0,
    countsAsFact: false,
  })

const onlyOurs = (
  services: ReadonlyArray<number>,
  household: string | undefined,
): Constraint => {
  let ours: ReadonlySet<number> = new Set(services)
  const asked = {
    services: [...services],
    ...(household !== undefined && { household }),
  }
  return {
    name: 'only_ours',
    toJson: () => asked,
    stored: () => ({ name: 'only_ours', ...asked }),
    result: () => ({}),
    reach: (weights) => weights.watch_providers.reach,
    evaluate: (_, films) =>
      Effect.gen(function* () {
        const owned = new Set(
          household === undefined
            ? []
            : (yield* readCollection(household)).map((f) => f.film),
        )
        const { sourceKeys } = yield* Environment
        const keyless = sourceKeys.FILMES_TMDB_CHAVE === undefined
        if (keyless && services.length > 0)
          yield* (yield* Run).warn(WITHOUT_KEY)
        if (!keyless && services.length > 0) {
          // A service under another TMDB id is the same service (#1186).
          const known = yield* (yield* Tmdb).streamingServices
          if (known !== null) ours = sameServiceIds(known, new Set(services))
        }
        const rest: Verdict =
          services.length === 0 ? drop() : keyless ? pass() : 'pending'
        return new Map(
          [...films.keys()].map((id) => [
            id,
            owned.has(id) ? pass([inCollection(id)]) : rest,
          ]),
        )
      }),
    resolve: (_, film, consult) =>
      Effect.gen(function* () {
        if (!consult) return drop()
        const offers = yield* (yield* Tmdb).watchProviders(film.id)
        return onOurs(offers, ours) ? pass() : drop()
      }),
  }
}

const storedServices = (stored: StoredConstraint): number[] => {
  const services = stored['services']
  return Array.isArray(services) ? services.map(Number) : []
}

const storedHousehold = (stored: StoredConstraint) => {
  const household = stored['household']
  return typeof household === 'string' && household !== '' ? { household } : {}
}

export const onlyOursModule: ConstraintModule<OnlyOursRequest> = {
  name: 'only_ours',
  read: ({ onlyOurs: asked }) =>
    Effect.gen(function* () {
      const services = asked?.services ?? []
      const household = asked?.household
      if (services.length === 0 && household === undefined) return undefined
      if (
        household !== undefined &&
        !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(household)
      )
        return yield* engineError(
          'invalid_usage',
          'onlyOurs: household é o slug de uma Casa',
        )
      if (!services.every((id) => Number.isSafeInteger(id) && id > 0))
        return yield* engineError(
          'invalid_usage',
          'onlyOurs: cada serviço é o id de um provedor do TMDB',
        )
      return onlyOurs([...new Set(services)], household)
    }),
  label: () => ONLY_OURS_LABEL,
  inherit: (request, stored) =>
    request.onlyOurs?.services !== undefined || stored === undefined
      ? request
      : {
          ...request,
          onlyOurs: {
            services: storedServices(stored),
            ...storedHousehold(stored),
          },
        },
}
