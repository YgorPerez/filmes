// The screen she is on, and how the next one opens.
import { type SetStateAction, useCallback, useRef, useState } from 'react'
import { type Screen, type ScreenLoader, type OpenOptions } from './app-screens'
import { screenNavigation } from './client'
import { device } from './app-device'
import { connectionLost, leaveOpening, screenOpening } from './app-openings'
import { isOnline } from './connection'
import { deadline, PAGE_LIMIT_MS } from './page-read'
import { opening, screenTab, shellAfter, freshScreen } from './loading'
import { openingPath, screenPath } from './routes'

/** The screen and the shelf screen whose header and tabs stay on her other
 * pages (#2148). */
export function useScreen() {
  const [{ screen, shell }, setState] = useState<{
    screen: Screen
    shell?: Screen
  }>({ screen: opening({ kind: 'start' }, { shape: 'home' }) })
  const setScreen = useCallback((next: SetStateAction<Screen>) => {
    setState((state) => {
      const screen = typeof next === 'function' ? next(state.screen) : next
      return {
        screen,
        shell:
          screen.kind === 'you' && !screen.back
            ? undefined
            : shellAfter(state.shell, screen),
      }
    })
  }, [])
  const [navigation] = useState(screenNavigation)
  const shown = useRef<{ load: ScreenLoader; isCurrent: () => boolean }>(
    undefined,
  )
  const open = useCallback(
    async (load: ScreenLoader, options: OpenOptions = {}) => {
      const { shelves = false, instead } = options
      const current = navigation.begin()
      // Nothing it still does after the limit reaches her.
      let over = false
      const isCurrent = () => !over && current()
      shown.current = { load, isCurrent }
      setScreen((current) => opening(current, options))
      const opened = screenOpening(openingPath(options))
      try {
        const result = await deadline(load(isCurrent), PAGE_LIMIT_MS)
        opened(screenPath(result, device.television))
        if (isCurrent()) setScreen(result)
      } catch (error) {
        const offline = !isOnline()
        if (isCurrent() && offline) connectionLost()
        opened()
        if (!isCurrent()) return
        const code =
          error instanceof Object && 'code' in error ? error.code : undefined
        if (shelves && code === 'pair') {
          setScreen({ kind: 'login' })
          return
        }
        over = true
        const kept = instead
          ? await deadline(instead(), 1000).catch(() => undefined)
          : undefined
        if (!current()) return
        setScreen(
          (before) =>
            kept ?? {
              kind: 'error',
              ...(offline && { waiting: { load, options } }),
              tab: screenTab(before),
            },
        )
      }
    },
    [navigation, setScreen],
  )
  /** Leaves the page on its way for one she tapped in the shell; what she
   * sees now stays current until she goes elsewhere. */
  const interrupt = useCallback(() => {
    leaveOpening()
    return navigation.begin()
  }, [navigation])
  /** A kept page came newer (#2152): the page she is on reads it again,
   * without the skeleton. */
  const reread = useCallback(async () => {
    const last = shown.current
    if (!last?.isCurrent()) return
    const next = await last.load(last.isCurrent).catch(() => undefined)
    if (next && last.isCurrent())
      setScreen((current) => freshScreen(current, next))
  }, [setScreen])
  return {
    screen,
    shelfShell: shell?.kind === 'shelf' ? shell : undefined,
    setScreen,
    open,
    interrupt,
    reread,
    afterDownload: navigation.afterDownload,
  }
}
