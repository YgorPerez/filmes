import { createElement, useSyncExternalStore, useEffect } from 'react'
import type { PageShape } from '@filmes/finder/page-shape'
import { PageSkeleton } from './page-skeleton'
import { weekdayDate } from './dates'

/** `pendingComponent` of a route that looks like `shape`. */
export const pendingShape = (shape: PageShape) =>
  function PendingPage() {
    return createElement(PageSkeleton, { shape })
  }

// The `<title>` of each page (#268): what the page is, then "Finder", so tabs and the history tell the pages apart.
// One table by route id, read by the root's `head` from the deepest match (`titleOf`), so no route names its own and
// a new page adds a line here. Code, not a component.

type Match = {
  routeId: string
  status: string
  loaderData?: unknown
  _notFound?: boolean
}

/** A field of the loader's data, when it is there. */
const read = (data: unknown, ...path: string[]): unknown =>
  path.reduce<unknown>(
    (value, key) =>
      typeof value === 'object' && value !== null
        ? (value as Record<string, unknown>)[key]
        : undefined,
    data,
  )

const text = (value: unknown) => (typeof value === 'string' ? value : null)

const NOT_FOUND = 'Página não encontrada'

const TITLES: Record<string, string | ((data: unknown) => string | null)> = {
  '/': 'Hoje',
  '/explorar': 'Explorar',
  '/_owner/amigos': 'Amigos',
  '/_owner/voce': 'Você',
  '/_owner/dica': 'Me dá uma dica',
  '/entrar': 'Entrar',
  '/exemplo': 'Um exemplo de Cartaz',
  '/_owner/sessoes/': 'Sessões',
  '/_owner/sessoes/nova': 'Nova Sessão',
  '/_owner/sessoes/$sessao/': (data) => {
    const date = text(read(data, 'page', 'session', 'date'))
    return date && `Sessão de ${weekdayDate(date)}`
  },
  '/_owner/sessoes/$sessao/contar': 'Contar como foi',
  '/_owner/pessoas/': 'Pessoas',
  '/_owner/pessoas/$pessoa/': (data) => text(read(data, 'page', 'name')),
  '/_owner/pessoas/$pessoa/importar': (data) => {
    const name = text(read(data, 'name'))
    return name && `Importar para ${name}`
  },
  '/_owner/pessoas/$pessoa/levar': (data) => {
    const name = text(read(data, 'name'))
    return name && `Levar daqui: ${name}`
  },
  '/_owner/casas/': 'Casas',
  '/_owner/casas/nova': 'Nova Casa',
  '/_owner/casas/$casa/': (data) => text(read(data, 'household', 'name')),
  '/filme/$id/': (data) => text(read(data, 'page', 'title')),
  '/serie/$id': (data) => text(read(data, 'page', 'title')),
  '/nome/$id': (data) => text(read(data, 'page', 'name')),
  '/_owner/meu-gosto/': 'Meu gosto',
  '/_owner/meu-gosto/notas': 'Dar notas',
  '/_owner/meu-gosto/importar': 'Importar',
  '/_owner/meu-gosto/levar': 'Levar daqui',
  '/_owner/meu-gosto/fila': 'Filmes para confirmar',
  '/_owner/meu-gosto/dados': 'Dados',
  '/_owner/meu-gosto/conta': 'Conta',
  '/trakt': 'Trakt',
  '/creditos': 'Créditos',
  '/u/$handle/': (data) => text(read(data, 'page', 'profile', 'name')),
  '/u/$handle/lista/$id': (data) => text(read(data, 'list', 'title')),
  '/_owner/listas/': 'Suas Listas',
  '/_owner/listas/$id': (data) => {
    const title = text(read(data, 'list', 'title'))
    return title && `Editar ${title}`
  },
  '/_owner/operacoes': 'Operações',
  // The link's pages: the names until a Presente is chosen (#275).
  '/participar': (data) => text(read(data, 'title')),
  '/participar/votar': 'Votar',
  '/participar/perguntas/': 'Perguntas de gosto',
}

/** "Sessões · Finder"; "Finder" with no name. */
const pageTitle = (name?: string | null) =>
  name ? `${name} · Finder` : 'Finder'

/** The title of the page the router matched: "Página não encontrada" when
 * an address leads nowhere, else the outermost route whose loader says it
 * `covers` its children (it shows in their place: the link closed), else
 * the deepest route's, else "Finder". */
export function titleOf(matches: readonly Match[]): string {
  if (matches.some((m) => m.status === 'notFound' || m._notFound === true))
    return pageTitle(NOT_FOUND)
  const cover = matches.find((m) => read(m.loaderData, 'covers') === true)
  const title = cover && TITLES[cover.routeId]
  if (typeof title === 'function') return pageTitle(title(cover?.loaderData))
  for (const match of [...matches].reverse()) {
    const title = TITLES[match.routeId]
    if (title !== undefined)
      return pageTitle(
        typeof title === 'string' ? title : title(match.loaderData),
      )
  }
  return pageTitle(null)
}

export const yearInReviewTitle = (name: string, year: number) =>
  `Retrospectiva de ${year} de ${name}`

// The page's body, for a layer portalled out of a form (the film's sheet, Indicar): null on the server and in the
// first render, the body once hydrated, so no render reads `document` before the browser has one.

const never = () => () => {}

/** `document.body` in the browser; null while rendering on the server. */
export function usePageBody(): HTMLElement | null {
  return useSyncExternalStore(
    never,
    () => document.body,
    () => null,
  )
}

export type StepsPath = 'ios' | 'in-app-ios'
export type InstallPath =
  | StepsPath
  | 'none'
  | 'prompt'
  | 'android'
  | 'migration'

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
// The apps that open links in a browser of their own: Facebook and Messenger (FBAN, FBAV, FB_IAB), Instagram,
// WhatsApp, Line, TikTok, LinkedIn, Snapchat, X, the Google app on the iPhone (GSA) and any Android WebView (`;
// wv)`).
const IN_APP =
  /FBAN|FBAV|FB_IAB|Instagram|WhatsApp|\bLine\/|musical_ly|Bytedance|TikTok|LinkedInApp|Snapchat|Twitter|\bGSA\/|; wv\)/u

const isApple = ({ userAgent, maxTouchPoints }: BrowserTraits) =>
  APPLE.test(userAgent) || (MAC.test(userAgent) && maxTouchPoints > 1)

/** Whether the page is open inside another app's browser. */
const isInAppBrowser = (userAgent: string) => IN_APP.test(userAgent)

function installPath(browser: BrowserTraits): InstallPath {
  if (ANDROID.test(browser.userAgent))
    return browser.standalone ? 'migration' : 'android'
  if (browser.standalone) return 'none'
  if (isApple(browser))
    return isInAppBrowser(browser.userAgent) ? 'in-app-ios' : 'ios'
  return browser.prompt ? 'prompt' : 'none'
}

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
    if (ANDROID.test(navigator.userAgent)) return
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

// The service worker of the installable app (`platform/pwa.ts`, #576), registered once the page has loaded, so it
// never competes with the page's own requests. A browser without it (or a failed registration) just goes on without
// the offline page. The install prompt the browser offers once the worker is in is kept from here on, for "Instalar o
// app" (#1302).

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
