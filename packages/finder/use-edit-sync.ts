import { useEffect } from 'react'
import { AppState, DeviceEventEmitter } from 'react-native'
import type { personalClient } from './personal'
export function useEditSync(
  account: ReturnType<typeof personalClient>,
  television: boolean,
) {
  useEffect(() => {
    if (television) return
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
