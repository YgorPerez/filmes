import {
  debridCredentialOf,
  householdDeeplKey,
  openSubtitlesLoginOf,
  readHousehold,
  type Engine,
  type Outcome,
} from '@filmes/engine'
import type {
  ServiceDetails,
  ServiceStatus,
  ServiceStatuses,
} from '@filmes/finder/administration'
import { debridStatus } from '../../server/debrid-account'
import { outsideFailed } from '../../server/outside-failure'
import { deeplStatus } from '../../server/subtitles/deepl'
import { openSubtitlesStatus } from '../../server/subtitles/opensubtitles-com'
import type { Owner } from './owners'

// The live status of the services a Casa configured (#2132, map #2129):
// each service's checker asks it with the Casa's login or key, which never
// leaves the server, and gets active with its detail, refused or
// unavailable. A checker that takes longer than TIMEOUT or throws is
// unavailable; an answer is kept AGE per Casa and service, so reloading the
// page spends no quota, and saving or removing the login forgets it. The
// save check of each service calls the same checker.

export type Service = keyof ServiceDetails

/** Asks the service, giving up when `signal` aborts. */
export type ServiceCheck<Detail> = (
  signal: AbortSignal,
) => Promise<ServiceStatus<Detail>>

/** The time the checks and the cache go by: `deadline(ms)` aborts once
 * `ms` passed. Tests give their own. */
export type ServiceClock = {
  now: () => number
  deadline: (ms: number) => AbortSignal
}

export const SYSTEM_CLOCK: ServiceClock = {
  now: () => Date.now(),
  deadline: (ms) => AbortSignal.timeout(ms),
}

const TIMEOUT = 5000
const AGE = 5 * 60_000
const UNAVAILABLE = { state: 'unavailable' } as const

/** The value a read found; null when it found none or did not open. */
const found = <A>(read: Outcome<A | null>) =>
  read.exitCode === 0 ? read.output : null

/** Each service's checker for the Casa, with its login or key read from
 * the engine; null when the Casa configured none. */
const CHECKERS: {
  [S in Service]: (
    engine: Engine,
    household: string,
  ) => Promise<ServiceCheck<ServiceDetails[S]> | null>
} = {
  opensubtitles: async (engine, household) => {
    const login = found(await engine.run(openSubtitlesLoginOf(household)))
    return login && ((signal) => openSubtitlesStatus(login, signal))
  },
  // #2134: the key of the chosen service; one that no longer opens is none.
  debrid: async (engine, household) => {
    const credential = found(await engine.run(debridCredentialOf(household)))
    return (
      credential &&
      ((signal) => debridStatus(credential.service, credential.key, signal))
    )
  },
  deepl: async (engine, household) => {
    const key = found(await engine.run(householdDeeplKey(household)))
    return key ? (signal) => deeplStatus(key, signal) : null
  },
}

/** The check, bounded by TIMEOUT; a failure is unavailable. */
export function checkService<Detail>(
  service: Service,
  check: ServiceCheck<Detail>,
  clock: ServiceClock,
): Promise<ServiceStatus<Detail>> {
  const signal = clock.deadline(TIMEOUT)
  const late = new Promise<typeof UNAVAILABLE>((resolve) => {
    if (signal.aborted) resolve(UNAVAILABLE)
    signal.addEventListener('abort', () => resolve(UNAVAILABLE), {
      once: true,
    })
  })
  const checked = check(signal).catch((error: unknown) => {
    outsideFailed(service, 'account', error)
    return UNAVAILABLE
  })
  return Promise.race([checked, late])
}

const kept = new Map<
  string,
  { until: number; status: Promise<ServiceStatus<unknown>> }
>()
const keyOf = (household: string, service: Service) =>
  household + '\0' + service

/** Forgets the Casa's status of `service`, after its login or key changed. */
export function forgetServiceStatus(household: string, service: Service) {
  kept.delete(keyOf(household, service))
}

/** Forgets every status: for tests. */
export const forgetServiceStatuses = () => kept.clear()

/** The check's answer, or the one of the last AGE: per Casa and service, or
 * per Chave do Finder (`platform-keys.ts`). */
export function cachedStatus<Detail>(
  household: string,
  service: Service,
  check: ServiceCheck<Detail>,
  clock: ServiceClock,
): Promise<ServiceStatus<Detail>> {
  const now = clock.now()
  for (const [key, entry] of kept) if (entry.until <= now) kept.delete(key)
  const key = keyOf(household, service)
  const hit = kept.get(key)
  if (hit) return hit.status as Promise<ServiceStatus<Detail>>
  const status = checkService(service, check, clock)
  kept.set(key, { until: now + AGE, status })
  return status
}

async function statusOf<S extends Service>(
  engine: Engine,
  household: string,
  service: S,
  clock: ServiceClock,
): Promise<ServiceStatuses> {
  const check = await CHECKERS[service](engine, household)
  return check
    ? { [service]: await cachedStatus(household, service, check, clock) }
    : {}
}

/** The status of each service the Casa configured, for a Dono member; null
 * for anyone else, or when the engine cannot say (the Casa is not read). */
export async function serviceStatuses(
  engine: Engine,
  household: string,
  owner: Owner,
  clock: ServiceClock,
): Promise<ServiceStatuses | null> {
  const found = await engine.run(readHousehold({ household }), {
    owner: owner.person,
  })
  if (found.exitCode !== 0) return null
  const services = Object.keys(CHECKERS) as Service[]
  const each = await Promise.all(
    services.map((service) => statusOf(engine, household, service, clock)),
  )
  return Object.assign({}, ...each) as ServiceStatuses
}
