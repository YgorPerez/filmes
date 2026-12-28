// The screen she is on, and how the next one opens.
import {
  type SetStateAction,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react'
import { type Screen, type ScreenLoader, type OpenOptions } from './app-screens'
import { type LoginPage, screenNavigation } from './client'
import { device } from './app-device'
import { newerHome } from './app-shelves'
import { connectionLost, leaveOpening, screenOpening } from './app-openings'
import { isOnline } from './connection'
import { deadline, PAGE_LIMIT_MS } from './page-read'
import {
  opening,
  screenTab,
  shellAfter,
  shownAfter,
  freshScreen,
  type AppScreen,
} from './loading'
import { openingPath, screenPath } from './routes'
import { visit } from './use-visit'
import { comesBack } from './visit'

const codeOf = (error: unknown) =>
  error instanceof Object && 'code' in error ? error.code : undefined

/** The screen and the shelf screen whose tabs stay on her other
 * pages (#2148). `entrance`: where a device without a Casa starts, when it
 * is not the login itself. */
export function useScreen(entrance?: (login: LoginPage) => Promise<Screen>) {
  // She comes back to the page she left when Android destroyed the activity
  // on its own (#3633).
  const [left] = useState(() => {
    const last = visit.last<AppScreen<Screen> | undefined>(
      'screen',
      () => undefined,
    )
    return last && comesBack(last.screen) ? last : undefined
  })
  const [shown, setState] = useState<AppScreen<Screen>>(
    left ?? { screen: opening({ kind: 'start' }, { shape: 'home' }) },
  )
  const { screen, shell } = shown
  useEffect(() => visit.begin(), [])
  useEffect(() => visit.keep('screen', shown), [shown])
  const setScreen = useCallback((next: SetStateAction<Screen>) => {
    setState((before) =>
      shownAfter(before, (screen) => {
        const asked = typeof next === 'function' ? next(screen) : next
        return device.television ? newerHome.enter(screen, asked) : asked
      }),
    )
  }, [])
  /** Changes the page she is on and the shelves behind it in place: what she
   * said of a title is so on both (#4230). */
  const setShelves = useCallback(
    (change: <S extends Screen>(screen: S) => S) =>
      setState((before) => {
        const screen = change(before.screen)
        const shell = shellAfter(before.shell && change(before.shell), screen)
        return screen === before.screen && shell === before.shell
          ? before
          : { screen, shell }
      }),
    [],
  )
  const [navigation] = useState(screenNavigation)
  const reading = useRef<{
    load: ScreenLoader
    isCurrent: () => boolean
    pending: boolean
    fresh: boolean
  }>(undefined)
  /** Says that the page it opened is drawn: the drawing is part of it
   * (#4867). */
  const drawn = useRef<() => void>(undefined)
  useEffect(() => {
    drawn.current?.()
    drawn.current = undefined
  })
  /** A kept page came newer (#2152): the page she is on reads it again,
   * without the skeleton. */
  const reread = useCallback(async () => {
    const last = reading.current
    if (!last?.isCurrent()) return
    if (last.pending) {
      last.fresh = true
      return
    }
    const next = await last.load(last.isCurrent).catch(() => undefined)
    if (next && last.isCurrent())
      setScreen((current) => freshScreen(current, next))
  }, [setScreen])
  const open = useCallback(
    async (load: ScreenLoader, options: OpenOptions = {}) => {
      const { shelves = false, instead } = options
      const current = navigation.begin()
      // Nothing it still does after the limit reaches her.
      let over = false
      const isCurrent = () => !over && current()
      // Even without the shelves option, choosing viewers can return a
      // saved shelf after sessions finish. Remember updates until we know
      // the screen: replaying Ajustes would restart approval (#5057).
      const page = { load, isCurrent, pending: true, fresh: false }
      reading.current = page
      // The way in for a device without a Casa is part of the same page, and
      // of its limit.
      const answer = async () => {
        const result = await load(isCurrent).catch((error: unknown): Screen => {
          if (shelves && codeOf(error) === 'pair') return { kind: 'login' }
          throw error
        })
        return entrance && result.kind === 'login' && isCurrent()
          ? entrance(result)
          : result
      }
      setScreen((current) => opening(current, options))
      const opened = screenOpening(openingPath(options))
      let result: Screen
      try {
        result = await deadline(answer(), PAGE_LIMIT_MS)
      } catch (error) {
        const offline = !isOnline()
        if (isCurrent() && offline) connectionLost()
        opened.failed(error, isCurrent())
        if (!isCurrent()) return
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
        return
      }
      const came = () => opened(screenPath(result, device.television))
      if (!isCurrent()) return came()
      drawn.current = came
      setScreen(result)
      if (result.kind !== 'shelf' && result.kind !== 'profiles') {
        reading.current = undefined
        return
      }
      page.pending = false
      if (page.fresh) void reread()
    },
    [navigation, setScreen, entrance, reread],
  )
  /** Leaves the page on its way for one she tapped in the shell; what she
   * sees now stays current until she goes elsewhere. */
  const interrupt = useCallback(() => {
    leaveOpening()
    return navigation.begin()
  }, [navigation])
  return {
    screen,
    /** She came back to it, and nothing has to open. */
    returned: !!left,
    shelfShell: shell?.kind === 'shelf' ? shell : undefined,
    setScreen,
    setShelves,
    open,
    interrupt,
    reread,
    afterDownload: navigation.afterDownload,
  }
}
