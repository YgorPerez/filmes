import type { ServiceClock } from '#/platform/household-services'

/** The time a Casa's service checks go by (#2132), moved by the test:
 * `late` makes every service miss its deadline, `time` is what the cache
 * reads, and `deadlines` keeps each deadline a check asked for. */
export function serviceClock() {
  const state = { time: 0, late: false, deadlines: [] as number[] }
  const clock: ServiceClock = {
    now: () => state.time,
    deadline: (ms) => {
      state.deadlines.push(ms)
      return state.late ? AbortSignal.abort() : new AbortController().signal
    },
  }
  return Object.assign(state, clock)
}
