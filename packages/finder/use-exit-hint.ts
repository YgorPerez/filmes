// Back at Início (#2149): the first says "Volte de novo para sair", a second soon after closes the app.
import { useEffect, useState } from 'react'
import { AppState, ToastAndroid } from 'react-native'
import { device } from './app-device'
import { EXIT_HINT, EXIT_WINDOW_MS, exitGuard } from './last-viewers'

/** `atRoot` while Back leaves the app; `atHome` answers a Back there, and
 * `exiting` is the TV's hint on the screen. */
export function useExitHint(atRoot: boolean) {
  const [exit] = useState(exitGuard)
  const [exiting, setExiting] = useState(false)
  useEffect(() => {
    if (!atRoot) return
    if (device.television) exit.arrive(Date.now())
    return () => {
      exit.reset()
      setExiting(false)
    }
  }, [atRoot, exit])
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
    if (device.television) setExiting(true)
    else ToastAndroid.show(EXIT_HINT, ToastAndroid.SHORT)
    return true
  }
  return { exiting: exiting && atRoot, atHome }
}
