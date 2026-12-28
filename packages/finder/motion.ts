import { reportFailure } from './failure-report.ts'

/** Motion stays off until this foreground session has an answer. A live
 * change supersedes any older Android read, even one still in flight. */
export function motionPreference(
  read: () => Promise<boolean>,
  set: (still: boolean) => void,
) {
  let front = false
  let revision = 0
  return {
    active(active: boolean) {
      front = active
      const asked = ++revision
      set(true)
      if (active)
        void read().then(
          (reduced) => {
            if (asked === revision) set(reduced)
          },
          () => {
            reportFailure({ operation: 'page', code: 'motion_unavailable' })
          },
        )
    },
    changed(reduced: boolean) {
      if (!front) return
      revision++
      set(reduced)
    },
    dispose() {
      revision++
    },
  }
}
