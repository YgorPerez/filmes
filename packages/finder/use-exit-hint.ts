// Back at Início (#2149): the first says "Volte de novo para sair", a second soon after closes the app.
import { useEffect, useState } from 'react'
import { AppState, BackHandler, ToastAndroid } from 'react-native'
import type { Screen } from './app-screens'
import { backStep } from './back'
import { backShown } from './page-frame'
import { EXIT_HINT, EXIT_WINDOW_MS, exitGuard } from './last-viewers'

/** `atRoot` while Back leaves the app; `atHome` answers a Back there, and
 * `exiting` is the TV's hint on the screen. */
function useExitHint(atRoot: boolean, television: boolean) {
  const [exit] = useState(exitGuard)
  const [exiting, setExiting] = useState(false)
  useEffect(() => {
    if (!atRoot) return
    if (television) exit.arrive(Date.now())
    return () => {
      exit.reset()
      setExiting(false)
    }
  }, [atRoot, exit, television])
  useEffect(() => {
    if (!exiting) return
    const timer = setTimeout(() => setExiting(false), EXIT_WINDOW_MS)
    // The player opens over Início, and the hint is Início's.
    const listener = AppState.addEventListener('change', () =>
      setExiting(false),
    )
    return () => {
      clearTimeout(timer)
      listener.remove()
    }
  }, [exiting])
  /** Whether the app stays open. */
  function atHome() {
    const press = exit.press(Date.now())
    if (press === 'exit') return false
    if (press === 'stay') return true
    // A toast is the system's: it stayed over the page she opened next, and on
    // the TV over the player (#3327).
    if (television) setExiting(true)
    else ToastAndroid.show(EXIT_HINT, ToastAndroid.SHORT)
    return true
  }
  return { exiting: exiting && atRoot, atHome }
}

export function useHardwareBack({
  screen,
  next,
  setScreen,
  back,
  television,
  hasShell,
}: {
  screen: Screen
  next: Screen
  setScreen: (screen: Screen) => void
  back: () => boolean
  television: boolean
  hasShell: boolean
}) {
  const atRoot = backStep(screen, hasShell).step === 'exit'
  const pending =
    !television &&
    atRoot &&
    screen.kind === 'shelf' &&
    next.kind === 'shelf' &&
    !!next.film
  const hint = useExitHint(atRoot && !pending, television)
  useEffect(() => {
    // A page's own Voltar comes to `back` too, which only leaves it: what is
    // open inside it is asked here (#3202).
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      if (backShown()) return true
      if (pending) {
        setScreen({ ...next, film: undefined })
        return true
      }
      return back()
    })
    return () => listener.remove()
  })
  return hint
}
