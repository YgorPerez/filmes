import { useRouter } from '@tanstack/react-router'
import { createElement, useSyncExternalStore, useEffect } from 'react'
import type { PageShape } from '@filmes/finder/page-shape'
import { PageSkeleton } from './page-skeleton'
import { weekdayDate } from './weekday-date'
import { openStorage } from './open-storage'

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

const numbered = (name: string, key: string) => (data: unknown) => {
  const id = read(data, key, 'id')
  return typeof id === 'number' ? `${name} ${id}` : null
}
const TITLES: Record<string, string | ((data: unknown) => string | null)> = {
  '/': 'Início',
  '/explorar': 'Explorar',
  '/_owner/amigos': 'Amigos',
  '/_owner/voce': 'Você',
  '/_owner/voce_/ajustes': 'Ajustes',
  '/_owner/voce_/perfil': 'Meu perfil',
  '/_owner/voce_/sobre': 'Sobre o Finder',
  '/_owner/dica': 'Me dá uma dica',
  '/entrar': 'Entrar',
  '/aceite': 'Antes de começar',
  '/exemplo': 'Um exemplo de Cartaz',
  '/_owner/sessoes/': 'Sessões',
  '/_owner/sessoes/nova': 'Pedir filme',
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
  '/privacidade': 'Política de privacidade',
  '/termos': 'Termos de uso',
  '/creditos_/bibliotecas': 'Bibliotecas de terceiros',
  '/u/$handle/': (data) => text(read(data, 'page', 'profile', 'name')),
  '/u/$handle/lista/$id': (data) => text(read(data, 'list', 'title')),
  '/_owner/listas/': 'Listas',
  '/_owner/listas/$id': (data) => {
    const title = text(read(data, 'list', 'title'))
    return title && `Editar ${title}`
  },
  '/_owner/operacoes': 'Operações',
  '/_owner/operacoes_/falhas/$numero': numbered('Falha', 'failure'),
  '/_owner/operacoes_/relatorios/$numero': numbered('Relatório', 'report'),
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
export type InstallPath = StepsPath | 'none' | 'android' | 'migration'

const APPLE = /\b(iPhone|iPad|iPod)\b/u
// iPadOS asks for the desktop site and says Macintosh, with touch.
const MAC = /\bMacintosh\b/u
const ANDROID = /\bAndroid\b/u
// The apps that open links in a browser of their own: Facebook and Messenger (FBAN, FBAV, FB_IAB), Instagram,
// WhatsApp, Line, TikTok, LinkedIn, Snapchat, X, the Google app on the iPhone (GSA) and any Android WebView (`;
// wv)`).
const IN_APP =
  /FBAN|FBAV|FB_IAB|Instagram|WhatsApp|\bLine\/|musical_ly|Bytedance|TikTok|LinkedInApp|Snapchat|Twitter|\bGSA\/|; wv\)/u

function clientPath(): InstallPath {
  const { userAgent, maxTouchPoints } = navigator
  const installed =
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as { standalone?: boolean }).standalone === true
  if (ANDROID.test(userAgent)) return installed ? 'migration' : 'android'
  if (
    !installed &&
    (APPLE.test(userAgent) || (MAC.test(userAgent) && maxTouchPoints > 1))
  )
    return IN_APP.test(userAgent) ? 'in-app-ios' : 'ios'
  return 'none'
}

const subscribe = () => () => {}
export function useInstallPath(): InstallPath {
  return useSyncExternalStore(subscribe, clientPath, () => 'none')
}

/** Whether this is the browser inside another app. */
export const insideAnotherApp = () => IN_APP.test(navigator.userAgent)

// The app invite (`app-invite.tsx`, #2946): who gets it is decided here, so a phone already invited, a computer and the
// installed app load nothing of it.

export type InvitePath = StepsPath | 'android'

// A TV's browser says Android too, and the sheet is a phone's.
const TELEVISION = /\bTV\b|\bAFT/u

const INVITED = 'filmes:instalar-agora-nao'
/** Its "Agora não" when the invite was at the end of Início (#2864). */
const INVITED_ON_ANDROID = 'finder.android.dismissed'

/** This phone is never invited again. */
export function answerAppInvite() {
  try {
    openStorage()?.setItem(INVITED, '1')
  } catch {
    // A full storage keeps nothing.
  }
}

function askInvite(): InvitePath | null {
  const path = clientPath()
  if (path === 'none' || path === 'migration') return null
  if (TELEVISION.test(navigator.userAgent)) return null
  // With no storage it would come back on every visit.
  const store = openStorage()
  if (!store || store.getItem(INVITED) || store.getItem(INVITED_ON_ANDROID))
    return null
  return path
}

// Asked once per page load: the sheet marks the phone as it opens.
let invite: InvitePath | null | undefined
const invited = () => (invite === undefined ? (invite = askInvite()) : invite)

/** How to install, on a phone that was not invited yet; else null. */
export const useAppInvite = () =>
  useSyncExternalStore(subscribe, invited, () => null)

// Leave the desktop browser's own install UI intact.
function hideAndroidPrompt() {
  if (!ANDROID.test(navigator.userAgent)) return
  const hide = (event: Event) => event.preventDefault()
  window.addEventListener('beforeinstallprompt', hide)
  return () => window.removeEventListener('beforeinstallprompt', hide)
}

const register = () => {
  navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {})
}

/** Takes a waiting version between two pages. Its code loads only once
 * there is another version than the active one. */
function useNextVersion() {
  const router = useRouter()
  useEffect(() => {
    const stop = new AbortController()
    const { signal } = stop
    void navigator.serviceWorker?.ready.then((reg) => {
      const load = () => {
        void import('./next-version')
          .then(({ takeNextVersion }) => takeNextVersion(router, reg, signal))
          .catch(() => {})
      }
      if (reg.installing || reg.waiting) load()
      else reg.addEventListener('updatefound', load, { once: true, signal })
    })
    return () => stop.abort()
  }, [router])
}

/** Registers `/sw.js` after the page's `load`. */
export function useServiceWorker() {
  useNextVersion()
  useEffect(hideAndroidPrompt, [])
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
