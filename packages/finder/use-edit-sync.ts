import { useEffect } from 'react'
import { AppState, DeviceEventEmitter } from 'react-native'
import type { personalClient } from './personal'
export function useEditSync(
  /** Of whoever may have edits waiting here; none, nothing to send. */
  account: ReturnType<typeof personalClient> | undefined,
  television: boolean,
) {
  useEffect(() => {
    if (television || !account) return
    const sync = () => void account.reconnect().catch(() => {})
    const network = DeviceEventEmitter.addListener('FinderSync', sync)
    const foreground = AppState.addEventListener('change', (state) => {
      if (state === 'active') sync()
    })
    sync()
    return () => {
      network.remove()
      foreground.remove()
    }
  }, [account, television])
}
