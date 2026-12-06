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

import { Effect } from 'effect'
import { Environment } from '../../runtime/Environment.ts'
import { engineError } from '../../runtime/EngineError.ts'
import { Run } from '../../runtime/Run.ts'
import { Tmdb } from '../../sources/Tmdb.ts'
import type { WatchProviders } from '../../sources/WatchProviders.ts'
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
  readonly onlyOurs?: { readonly services?: ReadonlyArray<number> }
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

const onlyOurs = (services: ReadonlyArray<number>): Constraint => {
  const ours = new Set(services)
  return {
    name: 'only_ours',
    toJson: () => ({ services: [...services] }),
    stored: () => ({ name: 'only_ours', services: [...services] }),
    result: () => ({}),
    reach: (weights) => weights.watch_providers.reach,
    evaluate: (_, films) =>
      Effect.gen(function* () {
        const { sourceKeys } = yield* Environment
        const keyless = sourceKeys.FILMES_TMDB_CHAVE === undefined
        if (keyless) yield* (yield* Run).warn(WITHOUT_KEY)
        const verdict: Verdict = keyless ? pass() : 'pending'
        return new Map([...films.keys()].map((id) => [id, verdict]))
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

export const onlyOursModule: ConstraintModule<OnlyOursRequest> = {
  name: 'only_ours',
  read: ({ onlyOurs: asked }) =>
    Effect.gen(function* () {
      const services = asked?.services ?? []
      if (services.length === 0) return undefined
      if (!services.every((id) => Number.isSafeInteger(id) && id > 0))
        return yield* engineError(
          'invalid_usage',
          'onlyOurs: cada serviço é o id de um provedor do TMDB',
        )
      return onlyOurs([...new Set(services)])
    }),
  label: () => ONLY_OURS_LABEL,
  inherit: (request, stored) =>
    request.onlyOurs?.services !== undefined || stored === undefined
      ? request
      : { ...request, onlyOurs: { services: storedServices(stored) } },
}
