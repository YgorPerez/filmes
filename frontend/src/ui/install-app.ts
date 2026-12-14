import { useSyncExternalStore, useEffect } from 'react'

// "Instalar o app" (#1302, map #1209): which way this browser installs the
// filmes, decided from what the browser says about itself. The installed
// app and the computer get nothing; an in-app browser (Instagram,
// WhatsApp, Facebook...) is sent to the real browser first, since none of
// them installs; Android takes the browser's own prompt when it gave one,
// else the steps in its menu; the iPhone and the iPad take the Share steps.
// The browser prompt below supplies the current state.

/** The way this browser installs: none, the native prompt, the steps of
 * the Android menu or of the iPhone's Share, or "open it in the browser"
 * first, on each phone. */
export type InstallPath =
  | 'none'
  | 'prompt'
  | 'android-menu'
  | 'ios'
  | 'in-app-android'
  | 'in-app-ios'

/** A path that shows steps in the sheet (the prompt shows the browser's). */
export type StepsPath = Exclude<InstallPath, 'none' | 'prompt'>

/** What the browser says about itself. */
interface BrowserTraits {
  readonly userAgent: string
  readonly maxTouchPoints: number
  /** Already the installed app (`display-mode: standalone`). */
  readonly standalone: boolean
  /** The browser gave its install prompt (`beforeinstallprompt`). */
  readonly prompt: boolean
}

const APPLE = /\b(iPhone|iPad|iPod)\b/u
// iPadOS asks for the desktop site and says Macintosh, with touch.
const MAC = /\bMacintosh\b/u
const ANDROID = /\bAndroid\b/u
// The apps that open links in a browser of their own: Facebook and
// Messenger (FBAN, FBAV, FB_IAB), Instagram, WhatsApp, Line, TikTok,
// LinkedIn, Snapchat, X, the Google app on the iPhone (GSA) and any
// Android WebView (`; wv)`).
const IN_APP =
  /FBAN|FBAV|FB_IAB|Instagram|WhatsApp|\bLine\/|musical_ly|Bytedance|TikTok|LinkedInApp|Snapchat|Twitter|\bGSA\/|; wv\)/u

const isApple = ({ userAgent, maxTouchPoints }: BrowserTraits) =>
  APPLE.test(userAgent) || (MAC.test(userAgent) && maxTouchPoints > 1)

/** Whether the page is open inside another app's browser. */
const isInAppBrowser = (userAgent: string) => IN_APP.test(userAgent)

function installPath(browser: BrowserTraits): InstallPath {
  if (browser.standalone) return 'none'
  const apple = isApple(browser)
  const android = !apple && ANDROID.test(browser.userAgent)
  if (!apple && !android) return 'none'
  if (isInAppBrowser(browser.userAgent))
    return apple ? 'in-app-ios' : 'in-app-android'
  if (apple) return 'ios'
  return browser.prompt ? 'prompt' : 'android-menu'
}

/** The address that opens this page in Android's own browser from an
 * in-app one: an `intent:` URL with no package, so Android picks the
 * browser she uses. */
export function browserIntent(href: string): string {
  const url = new URL(href)
  const scheme = url.protocol.replace(/:$/u, '')
  return `intent://${url.host}${url.pathname}${url.search}#Intent;scheme=${scheme};end`
}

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
function captureInstallPrompt(): () => void {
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

// The service worker of the installable app (`platform/pwa.ts`, #576),
// registered once the page has loaded, so it never competes with the
// page's own requests. A browser without it (or a failed registration)
// just goes on without the offline page. The install prompt the browser
// offers once the worker is in is kept from here on, for "Instalar o app"
// (#1302).

const register = () => {
  navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {})
}

/** Registers `/sw.js` after the page's `load`, and keeps the browser's
 * install prompt. */
export function useServiceWorker() {
  useEffect(captureInstallPrompt, [])
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return
    if (document.readyState === 'complete') {
      register()
      return
    }
    window.addEventListener('load', register, { once: true })
    return () => window.removeEventListener('load', register)
  }, [])
}
