// The screen she is on, and how the next one opens.
import { type SetStateAction, useCallback, useRef, useState } from 'react'
import { type Screen, type ScreenLoader, type OpenOptions } from './app-screens'
import { type LoginPage, screenNavigation } from './client'
import { opening, screenTab, shellAfter, freshScreen } from './loading'

/** The screen and the shelf screen whose header and tabs stay on her other
 * pages (#2148). `entrance`: where a device without a Casa starts, when it
 * is not the login itself. */
export function useScreen(entrance?: (login: LoginPage) => Promise<Screen>) {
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
      const { shelves = false } = options
      const isCurrent = navigation.begin()
      shown.current = { load, isCurrent }
      const enter = async (result: Screen) => {
        const next =
          entrance && result.kind === 'login' && isCurrent()
            ? await entrance(result)
            : result
        if (isCurrent()) setScreen(next)
      }
      setScreen((current) => opening(current, options))
      try {
        await enter(await load(isCurrent))
      } catch (error) {
        if (!isCurrent()) return
        const code =
          error instanceof Object && 'code' in error ? error.code : undefined
        if (shelves && code === 'pair') {
          await enter({ kind: 'login' })
          return
        }
        setScreen((current) => ({
          kind: 'error',
          retry: load,
          options,
          timeout: code === 'timeout',
          tab: screenTab(current),
        }))
      }
    },
    [navigation, setScreen, entrance],
  )
  /** Leaves the page on its way for one she tapped in the shell; what she
   * sees now stays current until she goes elsewhere. */
  const interrupt = useCallback(() => navigation.begin(), [navigation])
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
