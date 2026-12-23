import { DESTINATIONS } from '@filmes/finder/navigation'
import { homeLink } from '@filmes/finder/home-link'
import { useRouter } from '@tanstack/react-router'
import { useEffect, useSyncExternalStore } from 'react'
import type { Tab } from './ds/tab-bar'

export const FOLLOWER_VIEW = {
  /** The link on Amigos and on her own Perfil. */
  link: 'Como os outros me veem',
  /** Her Perfil open: what the page below is. */
  open: 'Assim quem te segue vê seu Perfil.',
  /** Her Perfil closed: nobody else sees anything. */
  closed: 'Seu Perfil está fechado: ninguém além de você o vê.',
  /** Her Perfil hidden by an admin (#603): nobody else sees it either. */
  hidden: 'Seu Perfil está oculto: ninguém além de você o vê.',
  /** The way back to her own view of it. */
  back: 'Voltar ao meu Perfil',
} as const

export const SHELL = {
  home: homeLink.label,
  /** The way in, on a public page a visitor reads (#594). */
  signIn: 'Entrar',
  /** The first stop of the Tab key, past the bars (#1060). */
  skip: 'Pular para o conteúdo',
  /** The strip under the bar while pushes keep failing, for an admin
   * (here, not in `operations`, so the shell does not load the
   * Operações copy, #898). */
  pushBanner: (pending: number, failures: number) =>
    `O envio dos dados falhou ${failures} vezes seguidas. ${pending === 1 ? '1 commit' : `${pending} commits`} na fila.`,
  pushBannerLink: 'Ver Operações',
} as const

// Which of the tabs (#987, map #985) each address belongs to: the tab the bar marks while the page is open.
// Every screen of the app is under one of them, at most two taps from its landing; the PR of #987 lists them all.
// Client-safe: the shell reads it on every page.

export const TAB_HREFS: Readonly<Record<Tab, string>> = {
  today: '/',
  explore: '/explorar',
  sessions: '/sessoes',
  friends: '/amigos',
  you: '/voce',
}

const under = (path: string, root: string) =>
  path === root || path.startsWith(`${root}/`)

/** The address roots of each tab. A Pessoa's pages are Amigos' (the
 * Pessoas the Dono watches with), but her own (`/pessoas/<ela>`, her
 * Perfil at `/u/<ela>`) are Você's. */
const ROOTS: readonly [Tab, readonly string[]][] = [
  ['today', ['/prateleiras']],
  ['sessions', ['/sessoes', '/como-foi', '/feedback']],
  [
    'explore',
    [
      '/explorar',
      '/galeria',
      '/lancamentos',
      '/chegou',
      '/buscar',
      '/filme',
      '/serie',
      '/nome',
    ],
  ],
  ['friends', ['/amigos', '/pessoas', '/u']],
  [
    'you',
    [
      '/voce',
      '/reproducao',
      '/meu-gosto',
      '/diario',
      '/historico',
      '/listas',
      '/estatisticas',
      '/casas',
      '/trakt',
      '/operacoes',
      '/creditos',
      '/privacidade',
      '/termos',
      '/notas',
      '/importar',
      '/exportar',
      '/fila',
    ],
  ],
]

/** The tab `path` sits under, for the Dono `self` (her slug); none for
 * `""` (the 404) or an address under no tab. */
export function tabOf(path: string, self: string): Tab | undefined {
  if (path === '/') return 'today'
  const own = encodeURIComponent(self)
  if (under(path, `/pessoas/${own}`) || under(path, `/u/${own}`)) return 'you'
  return ROOTS.find(([, roots]) => roots.some((root) => under(path, root)))?.[0]
}

// Where she came from (#1039): the page before this one in the app, by the history entry, with its title and the tab
// the bar marked there. A page reached from another tab keeps that tab lit (the Hoje guide's Importar stays under
// Hoje), and a page whose way back depends on the way in (the film's page, a name's, Avaliar, Seguindo, Estatísticas)
// says where she was and goes back there, by the browser's history, so the page she left comes back as she left it.
// The entries live in the tab's session, so a reload keeps them; the server knows none, and the page it draws has the
// fixed way back until the browser takes over.

export type CameFrom = {
  /** The page she came from. */
  readonly href: string
  /** Its name, the `<title>` without " · Finder"; empty when it had none. */
  readonly title: string
  /** The tab the bar marked there. */
  readonly tab: Tab | null
  /** The history entry right before this one: back goes there. */
  readonly direct: boolean
}

const STORAGE_KEY = 'filmes-came-from'
const SEARCH_KEY = 'filmes-explore-search'
/** The entries a session keeps, the newest. */
const KEEP = 50

const trail = new Map<string, CameFrom>()
let current: CameFrom | null = null
let exploreSearch = ''
const listeners = new Set<() => void>()

const set = (
  next: CameFrom | null,
  location: { pathname: string; searchStr: string },
) => {
  if (location.pathname === TAB_HREFS.explore) {
    exploreSearch = location.searchStr
    try {
      sessionStorage.setItem(SEARCH_KEY, exploreSearch)
    } catch {
      // Storage blocked: keep the search in memory.
    }
  }
  current = next
  for (const listener of listeners) listener()
}

/** Calls `listener` as she arrives at each page. */
export const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function restore() {
  try {
    const search = sessionStorage.getItem(SEARCH_KEY)
    exploreSearch = search?.startsWith('?') ? search : ''
    const saved: unknown = JSON.parse(
      sessionStorage.getItem(STORAGE_KEY) ?? '[]',
    )
    if (!Array.isArray(saved)) return
    for (const pair of saved as [string, CameFrom][]) trail.set(...pair)
  } catch {
    // No storage (a private window, blocked site data): memory only.
  }
}

function save() {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify([...trail].slice(-KEEP)))
  } catch {
    // As above.
  }
}

/** The tab the bar marks now (`data-tab` on its links). */
function markedTab(): Tab | null {
  const tab = document.querySelector<HTMLElement>(
    '[data-tab][aria-current="page"]',
  )?.dataset.tab
  return DESTINATIONS.find((t) => t.id === tab)?.id ?? null
}

/** The page's name from its `<title>` ("Galeria · Finder"). */
const pageName = (title: string) =>
  title === 'Finder' ? '' : title.replace(/ · Finder$/, '')

type Location = {
  readonly href: string
  readonly pathname: string
  readonly state: { readonly __TSR_key?: string; readonly __TSR_index?: number }
}

/** What `to` came from, as she goes from `from` to it; null where it is
 * the first page of the tab or the way in is not known. */
export function entryFor(
  from: Location | undefined,
  to: Location,
  known: ReadonlyMap<string, CameFrom>,
  here: { title: string; tab: Tab | null },
): CameFrom | null {
  const key = to.state.__TSR_key
  if (key !== undefined && known.has(key)) return known.get(key) ?? null
  if (from === undefined) return null
  const [was, is] = [from.state.__TSR_index, to.state.__TSR_index]
  // The same page with another query: it came from where that one did,
  // right before it still when the query replaced the entry.
  if (from.pathname === to.pathname) {
    const before = from.state.__TSR_key
    const entry = before === undefined ? undefined : known.get(before)
    return entry ? { ...entry, direct: entry.direct && is === was } : null
  }
  // Back (or forward) to an entry it never saw: not the way in.
  if (was !== undefined && is !== undefined && is <= was) return null
  return {
    href: from.href,
    title: pageName(here.title),
    tab: here.tab,
    direct: true,
  }
}

/** Keeps the way in to `to` for the session. */
function follow(from: Location | undefined, to: Location) {
  const entry = entryFor(from, to, trail, {
    title: document.title,
    tab: markedTab(),
  })
  const key = to.state.__TSR_key
  if (key !== undefined && entry !== null && !trail.has(key)) {
    trail.set(key, entry)
    save()
  }
  return entry
}

const ARRIVAL_KEY = 'filmes-arrival'

/** Goes on to `to` in a new document, which keeps the history entry the
 * router made for it (`arrive`) and the way in. */
export function openDocument(from: Location, to: Location) {
  follow(from, to)
  try {
    sessionStorage.setItem(ARRIVAL_KEY, JSON.stringify([to.href, to.state]))
  } catch {
    // No storage: the page opens as the first of the tab.
  }
  window.location.assign(to.href)
}

/** The other side, before the router reads the history. */
export function arrive() {
  try {
    const saved = sessionStorage.getItem(ARRIVAL_KEY)
    if (!saved) return
    sessionStorage.removeItem(ARRIVAL_KEY)
    const [href, state] = JSON.parse(saved) as [string, unknown]
    const { pathname, search, hash } = window.location
    if (window.history.state === null && href === pathname + search + hash)
      window.history.replaceState(state, '')
  } catch {
    // As above.
  }
}

/** Follows the router's moves; once, in the root. */
export function useTrackCameFrom() {
  const router = useRouter()
  useEffect(() => {
    restore()
    const location = router.state.location
    const first = location.state.__TSR_key
    set((first !== undefined && trail.get(first)) || null, location)
    return router.subscribe('onBeforeNavigate', (event) => {
      if (!event.hrefChanged) return
      set(follow(event.fromLocation, event.toLocation), event.toLocation)
    })
  }, [router])
}

/** Where she came from; null on the server and before the browser knows. */
export const useCameFrom = () =>
  useSyncExternalStore(
    subscribe,
    () => current,
    () => null,
  )

/** The way back of a page whose way in varies: the page she came from,
 * by its name, else `fallback`. */
export function useBack(fallback: { href: string; label: string }) {
  const came = useCameFrom()
  const search = useSyncExternalStore(
    subscribe,
    () => exploreSearch,
    () => '',
  )
  const samePage = came?.href.split(/[?#]/)[0] === fallback.href
  if (fallback.href === TAB_HREFS.explore) {
    // Keep the exact entry for history Back (pages and scroll). A fresh
    // page has no entry, only the last search in this tab (#1689).
    if (samePage) return { href: came.href, label: fallback.label }
    if (came === null && search)
      return { href: fallback.href + search, label: fallback.label }
  }
  // Where the page goes back to anyway: its own name for it.
  if (!came?.title || samePage) return fallback
  return { href: came.href, label: came.title }
}

/** Whether a click on a way back (`data-back`) to `href` may go back in
 * the history instead: the page she came from, right before this one. */
export const goesBack = (href: string) =>
  current !== null && current.direct && current.href === href

export const plainClick = (
  event: React.MouseEvent<HTMLAnchorElement> | MouseEvent,
) =>
  !event.defaultPrevented &&
  event.button === 0 &&
  ![event.metaKey, event.ctrlKey, event.altKey, event.shiftKey].some(Boolean)
