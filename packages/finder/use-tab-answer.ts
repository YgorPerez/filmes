// A tapped tab lights at once (#4816), and its page is drawn right after.
import { useEffect, useEffectEvent, useState } from 'react'
import { BackHandler, DeviceEventEmitter } from 'react-native'

type Tapped = {
  id: string
  /** Its page was asked for. */
  gone?: true
  /** Back came before that, and goes after it. */
  back?: true
}

/** The lit tab, and what a tap does. Lighting the tab and opening its page in
 * one drawing held the tab until the whole page was built (#4816): the tap
 * draws the bar alone, and `go` comes in the next turn, once Android has it.
 * `heading`: the tab of the page she is on the way to. */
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
  const leave = useEffectEvent((id: string, back?: true) => {
    tap({ id, gone: true, back })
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
    const next = setTimeout(() => leave(id))
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      clearTimeout(next)
      leave(id, true)
      return true
    })
    return () => {
      clearTimeout(next)
      listener.remove()
    }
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
