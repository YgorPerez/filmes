import { useEffect, useState } from 'react'
import { device, lastLaunch } from './app-device'
import type { LaunchShell } from './launch-shell'

/** What the last launch says of her shell while this one has shown no page:
 * undefined while the device has not said, null on the TV, with nothing kept
 * and once a page came. */
export function useLaunchShell(screen: {
  kind: string
  switching?: boolean
}): LaunchShell | null | undefined {
  const [expected, expect] = useState(lastLaunch.known)
  const [launching, setLaunching] = useState(!device.television)
  const opening = screen.kind === 'start' && !screen.switching
  if (launching && !opening) setLaunching(false)
  useEffect(() => {
    let current = true
    void lastLaunch.ready.then((shell) => {
      if (current) expect(shell)
    })
    return () => {
      current = false
    }
  }, [])
  return launching && opening ? expected : null
}
