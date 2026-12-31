// A tapped tab lights at once (#4816), and its page is drawn right after.
import { useEffect, useEffectEvent, useState } from 'react'
import { BackHandler, DeviceEventEmitter } from 'react-native'

type Tapped = {
  id: string
  /** Its page was asked for, and this drawing has it. */
  gone?: true
  /** Back came before that, and goes after it. */
  back?: true
}

/** The lit tab, and what a tap does. Lighting the tab and opening its page in
 * one drawing held the tab until the whole page was built (#4816): the tap
 * draws the bar alone, and `go` comes as soon as it is drawn. A timer there
 * waited for the next frame, and the page came later. `heading`: the tab of
 * the page she is on the way to. */
export function useTabAnswer(
  current: string,
  heading: string | undefined,
  go: (id: string) => void,
) {
  const [tapped, tap] = useState<Tapped>()
  // Her page came, or she is on the way to another one.
  if (
    tapped?.gone &&
    !tapped.back &&
    (heading !== tapped.id || current === tapped.id)
  )
    tap(undefined)
  const leave = useEffectEvent((id: string) => {
    tap({ id, gone: true })
    go(id)
  })
  useEffect(() => {
    if (!tapped) return
    const { id, gone, back } = tapped
    if (gone) {
      if (!back) return
      // The app hears Back again on the page the tap asked for, as when the
      // tap had drawn it by then.
      const again = setTimeout(() => {
        tap({ id, gone })
        DeviceEventEmitter.emit('hardwareBackPress')
      })
      return () => clearTimeout(again)
    }
    // Back before the page is drawn would be answered by the one she left.
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      tap({ id, gone: true, back: true })
      return true
    })
    // Past the tap's event: React draws what this asks for in another task.
    queueMicrotask(() => leave(id))
    return () => listener.remove()
  }, [tapped])
  return {
    lit: tapped?.id ?? current,
    press: (id: string) => {
      // Her lit tab has nothing to light: it starts its page over.
      if (id === current && !tapped) go(id)
      else tap({ id })
    },
  }
}
