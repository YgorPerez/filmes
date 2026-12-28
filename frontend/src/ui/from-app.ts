import { useEffect, useSyncExternalStore } from 'react'

// Whether this tab was opened by the Finder on her phone (#4231). The address says so only on the first page: she goes to
// the service and comes back without it, so the tab remembers.

const KEY = 'filmes-from-app'
const never = () => () => undefined

function kept() {
  try {
    return sessionStorage.getItem(KEY) === '1'
  } catch {
    // Storage blocked: the link shows while the address says it.
    return false
  }
}

export function useFromApp(now: boolean) {
  useEffect(() => {
    if (!now) return
    try {
      sessionStorage.setItem(KEY, '1')
    } catch {
      // As above.
    }
  }, [now])
  const before = useSyncExternalStore(never, kept, () => false)
  return now || before
}
