import { DESTINATIONS } from '@filmes/finder/navigation'
import { homeLink } from '@filmes/finder/home-link'
import { useRouter } from '@tanstack/react-router'
import { useEffect, useSyncExternalStore } from 'react'
import type { Tab } from './ds/tab-bar'

// A name in a film's sheet (an actor, a director, the crew) is a link to `/nome/<QID>` (#1534). Back from there
// brings the sheet back open on the same film: as she taps the name, the sheet keeps the film (and what the screen
// under it needs to be the same, `state`: the swipe's turns) in this tab's storage, under the address it was opened
// at; the screen that opens the sheet takes it once, as it comes back to that address. Kept a while only, so an old
// one never opens a sheet by surprise. Storage that throws or is missing keeps nothing, and Back shows the screen
// alone. "Abrir página" keeps it the same way (#1585): opened from a vote, the film's page says "Voltar à votação"
// (`keptVote`), and the link and Back both come to the same card. Code, not a piece.

const KEY = 'filmes-ficha-volta'

/** How long a kept sheet waits for Back. */
const FRESH_MS = 30 * 60 * 1000

export type KeptSheet = {
  film: string
  /** The section the sheet was opened on (#1534: "Fatos de cada um"). */
  section?: 'people'
  /** What the screen under the sheet keeps for itself. */
  state?: unknown
  /** The sheet is a vote's card (#1585): the film's page leads back to
   * it. */
  vote?: true
}

type Stored = KeptSheet & { at: string; when: number }

const here = () => `${window.location.pathname}${window.location.search}`

function storage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage
  } catch {
    return null
  }
}

/** Keeps `kept` for Back to this address. */
function keepSheet(kept: KeptSheet) {
  try {
    storage()?.setItem(
      KEY,
      JSON.stringify({ ...kept, at: here(), when: Date.now() }),
    )
  } catch {
    // Storage full or off: Back shows the screen alone.
  }
}

/** The sheet kept for this address, if any, left in place. */
export function peekSheet(): KeptSheet | null {
  try {
    const raw = storage()?.getItem(KEY)
    if (!raw) return null
    const kept = JSON.parse(raw) as Partial<Stored>
    if (
      typeof kept.film !== 'string' ||
      kept.at !== here() ||
      typeof kept.when !== 'number' ||
      Date.now() - kept.when > FRESH_MS
    )
      return null
    return {
      film: kept.film,
      ...(kept.section === 'people' && { section: 'people' as const }),
      ...(kept.state !== undefined && { state: kept.state }),
      ...(kept.vote === true && { vote: true as const }),
    }
  } catch {
    return null
  }
}

/** The vote a sheet was kept from (#1585), still fresh: its address,
 * wherever she is now; else null. */
function keptVote(): string | null {
  try {
    const raw = storage()?.getItem(KEY)
    if (!raw) return null
    const kept = JSON.parse(raw) as Partial<Stored>
    return kept.vote === true &&
      typeof kept.at === 'string' &&
      typeof kept.when === 'number' &&
      Date.now() - kept.when <= FRESH_MS
      ? kept.at
      : null
  } catch {
    return null
  }
}

/** Whether a click opens the link here: the left button, no key held,
 * no other tab. */
const plain = (event: MouseEvent, link: Element | null | undefined) =>
  event.button === 0 &&
  !event.metaKey &&
  !event.ctrlKey &&
  !event.shiftKey &&
  !event.altKey &&
  !link?.getAttribute('target')

/** The "Abrir página" link's click (#1585): a plain one keeps the sheet
 * (`kept()`) for Back, as a name's does. */
export const keepOnOpen =
  (kept: () => KeptSheet) =>
  (event: { nativeEvent: MouseEvent; currentTarget: Element }) => {
    if (plain(event.nativeEvent, event.currentTarget)) keepSheet(kept())
  }

/** The sheet kept for this address, taken: a second Back, or a reload,
 * opens the screen alone. With `film`, only that film's. */
export function takeSheet(film?: string): KeptSheet | null {
  const kept = peekSheet()
  if (!kept || (film !== undefined && kept.film !== film)) return null
  try {
    storage()?.removeItem(KEY)
  } catch {
    // Nothing to take back.
  }
  return kept
}

/** A ref for a sheet's body: a plain click on a name's link inside it
 * keeps the sheet (`kept()`) for Back. A click for a new tab leaves this
 * screen as it is. A native listener in the capture phase, so the link's
 * own click goes on as before. */
export function nameClicks(kept: () => KeptSheet) {
  return (node: HTMLElement | null) => {
    if (node === null) return
    const listen = (event: MouseEvent) => {
      const target = event.target as Element | null
      const link = target?.closest?.('a[href]')
      const href = link?.getAttribute('href') ?? ''
      if (!href.startsWith('/nome/') || !plain(event, link)) return
      keepSheet(kept())
    }
    node.addEventListener('click', listen, true)
    return () => node.removeEventListener('click', listen, true)
  }
}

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
  /** At the foot of every page and in the player's Opções (#2928). */
  report: 'Relatar problema',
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

const subscribe = (listener: () => void) => {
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
      const entry = entryFor(event.fromLocation, event.toLocation, trail, {
        title: document.title,
        tab: markedTab(),
      })
      const key = event.toLocation.state.__TSR_key
      if (key !== undefined && entry !== null && !trail.has(key)) {
        trail.set(key, entry)
        save()
      }
      set(entry, event.toLocation)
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

/** The vote's card she opened this page from (#1585): the address of the
 * vote, which kept the card's sheet as she tapped "Abrir página", when she
 * came here from it (or the way in is not known, a page the server drew);
 * else null. Null on the server: the storage is the tab's. */
export function useVoteBack(): string | null {
  const came = useCameFrom()
  const vote = useSyncExternalStore(subscribe, keptVote, () => null)
  if (vote === null) return null
  // By the path: the router may write the vote's query its own way.
  const path = (href: string) => href.split(/[?#]/)[0]
  return came === null || path(came.href) === path(vote) ? vote : null
}

export const plainClick = (
  event: React.MouseEvent<HTMLAnchorElement> | MouseEvent,
) =>
  !event.defaultPrevented &&
  event.button === 0 &&
  ![event.metaKey, event.ctrlKey, event.altKey, event.shiftKey].some(Boolean)
