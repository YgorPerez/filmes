// The screen she is on, and how the next one opens.
import {
  type SetStateAction,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react'
import { type Screen } from './app-screens'
import { type LoginPage, screenNavigation } from './client'
import { device } from './app-device'
import { newerHome } from './app-shelves'
import { leaveOpening } from './app-openings'
import { opening, shellAfter, shownAfter, type AppScreen } from './loading'
import { screenOpener } from './screen-opener'
import { visit } from './use-visit'
import { comesBack } from './visit'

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
  const { open, reread, drawn } = useMemo(
    () =>
      screenOpener({
        navigation,
        setScreen,
        television: device.television,
        entrance,
      }),
    [navigation, setScreen, entrance],
  )
  useEffect(() => drawn())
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
