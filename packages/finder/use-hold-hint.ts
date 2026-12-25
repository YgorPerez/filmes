// The line that teaches the held OK (#3423), as `hold-hint.ts` decides it.
import { createContext, useEffect, useSyncExternalStore } from 'react'
import { AppState } from 'react-native'
import type { HoldHint } from './hold-hint'

/** Hears that she held OK on a card. */
export const HeldOk = createContext<() => void>(() => undefined)

/** Whether it is on the screen; `there` while she sees Início with titles. */
export function useHoldHint(hint: HoldHint, there: boolean) {
  useEffect(() => {
    if (!there) return
    const leave = hint.arrive()
    // The player opens over Início, and the line is Início's.
    const listener = AppState.addEventListener('change', leave)
    return () => {
      leave()
      listener.remove()
    }
  }, [hint, there])
  return useSyncExternalStore(hint.listen, hint.shown)
}
