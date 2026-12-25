// What waits for the profile in use, on the TV (#3425), and when it is read.
import { useEffect, useState, useSyncExternalStore } from 'react'
import { AppState, DeviceEventEmitter } from 'react-native'
import { client, device, network } from './app-device'
import type { Screen, ShelfScreen } from './app-screens'
import { waitingCount, waitingNotices } from './waiting-notices'

/** `shell`: her shelves. The phone has the notices on Início, and follows
 * nobody here. */
export function useWaitingNotices(
  screen: Screen,
  shell: ShelfScreen | undefined,
) {
  const [notices] = useState(() => waitingNotices(network))
  const shown = useSyncExternalStore(notices.listen, notices.now)
  // Once her shelves are on the screen: Início waits for none of this.
  const ready = device.television && shell && !shell.pending ? shell : undefined
  const household = ready?.household
  const viewers = ready?.viewers
  const chooser = ready?.chooser
  useEffect(() => {
    notices.follow(
      household && viewers && chooser
        ? {
            person: chooser.person,
            alone: viewers.length === 1,
            choose: () => client.remember(household, viewers, chooser),
          }
        : undefined,
    )
  }, [notices, household, viewers, chooser])
  // Each time she comes to Você, and once her PIN opens it.
  const you = screen.kind === 'menu' ? screen.home : undefined
  useEffect(() => {
    if (you) void notices.read()
  }, [notices, you])
  useEffect(() => {
    const read = () => void notices.read()
    const sync = DeviceEventEmitter.addListener('FinderViewingSync', read)
    const state = AppState.addEventListener('change', (now) => {
      if (now === 'active') read()
    })
    return () => {
      sync.remove()
      state.remove()
    }
  }, [notices])
  return { ...notices, shown, mark: waitingCount(shown) > 0 }
}
