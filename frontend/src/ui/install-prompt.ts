import { useSyncExternalStore } from 'react'
import { installPath, type InstallPath } from './install-app'

// The browser's side of "Instalar o app" (#1302, map #1209): the install
// prompt Android's browsers offer (`beforeinstallprompt`), kept from the
// moment the root mounts (`captureInstallPrompt`, from `__root.tsx`, so
// the event is never missed while a page loads), and whether the app was
// just installed. `useInstallPath` reads them with what the browser says
// about itself; on the server, and before hydration, it is `none`, so
// nothing about installing is drawn until the browser has said.

/** The event Chrome and its kin fire when the page can be installed. */
interface InstallPromptEvent extends Event {
  prompt(): Promise<void>
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

interface InstallState {
  readonly prompt: InstallPromptEvent | null
  readonly installed: boolean
}

let state: InstallState = { prompt: null, installed: false }
const listeners = new Set<() => void>()

function set(next: Partial<InstallState>) {
  state = { ...state, ...next }
  for (const listener of listeners) listener()
}

/** Keeps the browser's install prompt for "Instalar o app" (the browser's
 * own mini bar stays away) and hears when the app is installed. */
export function captureInstallPrompt(): () => void {
  const onPrompt = (event: Event) => {
    event.preventDefault()
    set({ prompt: event as InstallPromptEvent })
  }
  const onInstalled = () => set({ prompt: null, installed: true })
  window.addEventListener('beforeinstallprompt', onPrompt)
  window.addEventListener('appinstalled', onInstalled)
  return () => {
    window.removeEventListener('beforeinstallprompt', onPrompt)
    window.removeEventListener('appinstalled', onInstalled)
  }
}

/** Opens the browser's own install prompt. A prompt is good once: after
 * it, Android's path is its menu, or nothing once installed. */
export async function promptInstall(): Promise<void> {
  const event = state.prompt
  if (event === null) return
  set({ prompt: null })
  await event.prompt()
  const { outcome } = await event.userChoice
  if (outcome === 'accepted') set({ installed: true })
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

const standalone = () =>
  window.matchMedia('(display-mode: standalone)').matches ||
  (navigator as { standalone?: boolean }).standalone === true

let last: { state: InstallState; path: InstallPath } | null = null

function clientPath(): InstallPath {
  if (last?.state === state) return last.path
  const path = state.installed
    ? 'none'
    : installPath({
        userAgent: navigator.userAgent,
        maxTouchPoints: navigator.maxTouchPoints,
        standalone: standalone(),
        prompt: state.prompt !== null,
      })
  last = { state, path }
  return path
}

/** How this browser installs the filmes, as it is now. */
export function useInstallPath(): InstallPath {
  return useSyncExternalStore(subscribe, clientPath, () => 'none')
}
