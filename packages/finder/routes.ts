// The app's pages on the site's paths (#2755, map #2752): Expo Router
// holds the path of the page she sees, and a link to a path opens it.

import { LINK_HOST } from './app-links.ts'
import {
  facetLinkFilters,
  linkFilters,
  nameLinkFilters,
} from './explore-link.ts'
import { isNameId } from './name-page.ts'
import type { NameSearch } from './name-search.ts'
import { FACET_PARAM, facetHref, facetOf, type Facet } from './facet-page.ts'
import { similarOn } from './similar-list.ts'
import { readFinderQr } from './finder-qr.ts'
import type { DeviceDestination } from './navigation.ts'
import type { PageShape } from './page-shape.ts'
import { isTvCode } from './tv-code.ts'

type Shown = {
  kind: string
  id?: string
  person?: string
  section?: string
  settings?: true
  technical?: true
  route?: unknown
  film?: { id: string; kind?: string }
  facet?: Facet
  search?: ShownSearch
  /** The filters over the Parecidos of its title (#3841). */
  similar?: ShownSearch & { film: string }
}

type ShownSearch = {
  query?: string
  filters?: unknown
  editing?: boolean
  facet?: string
}

/** The filters' two screens over Explorar (#2770): the facets, then one. */
const FILTERS_PATH = '/explorar/filtros'

/** The remote of the TV, full screen over her shell (#3036). */
export const REMOTE_PATH = '/controle-remoto'

/** Her pages under Você that the TV and the avatar menu open. */
const SECTIONS: Readonly<Record<string, string>> = {
  history: 'historico',
  lists: 'listas',
  preview: 'perfil',
  friends: 'amigos',
  taste: 'meu-gosto',
  stats: 'estatisticas',
}

/** One path a page has, whatever it holds. */
const PATHS: Readonly<Record<string, string>> = {
  sessions: '/sessoes',
  ask: '/sessoes/nova',
  you: '/voce',
  toWatch: '/para-ver',
  accounts: '/voce/contas',
  device: '/voce/aparelho',
  reports: '/voce/relatorios',
  services: '/voce/servicos',
  about: '/voce/sobre',
  import: '/voce/importar',
  site: '/voce/no-site',
  connect: '/voce/conectar-celular',
  remote: REMOTE_PATH,
  administration: '/voce/administrar',
  downloads: '/downloads',
  login: '/entrar',
  pair: '/parear',
  profiles: '/perfis',
}

/** The path of the filters she is editing, over the page they are of. */
const filtersPath = ({ editing, filters, facet }: ShownSearch = {}) => {
  if (!editing || !filters) return undefined
  return facet === undefined
    ? FILTERS_PATH
    : FILTERS_PATH + '/' + encodeURIComponent(facet)
}

/** The path of the page a screen shows; none for one on its way or one
 * that failed, which stay on the path they were opened on. */
export function screenPath(
  screen: Shown,
  television: boolean,
): string | undefined {
  switch (screen.kind) {
    case 'shelf':
      if (screen.film)
        return (
          filtersPath(similarOn(screen)) ??
          (screen.film.kind === 'show' ? '/serie/' : '/filme/') + screen.film.id
        )
      if (screen.search)
        return (
          filtersPath(screen.search) ??
          (television && !screen.search.filters ? '/buscar' : '/explorar')
        )
      return '/'
    case 'facet':
      return (
        filtersPath(screen.search) ?? (screen.facet && facetHref(screen.facet))
      )
    case 'name':
      return '/nome/' + screen.id
    case 'menu':
      return screen.settings ? '/voce/ajustes' : '/voce'
    case 'household':
      return screen.technical ? '/voce/ajustes-tecnicos' : '/voce/casa'
    case 'session':
      return '/sessoes/' + screen.id
    case 'library':
    case 'unlock':
      return '/downloads/' + screen.person
    case 'friends':
      // Over the title it opened from (#3832), which stays under it.
      return screen.route ? '/voce/resenha' : '/amigos'
    case 'social':
      return '/voce/' + (SECTIONS[screen.section ?? ''] ?? 'perfil')
    default:
      return PATHS[screen.kind]
  }
}

/** The pages of one thing each, whose path ends in it. */
const ONE_OF =
  /^\/(filme|serie|nome|estudio|pais|idioma|sessoes|downloads|explorar\/filtros)\/(?!nova$).+$/

/** What a Relatório de falha says of the page at `path` (#3167): its route,
 * with a name for what is hers or a title's, and the title it is about. */
export const routePlace = (path: string) => ({
  route: path.replace(ONE_OF, '/$1/$id'),
  film: /\/(tt\d{7,10})$/.exec(path)?.[1],
})

const TAB_PATHS: Readonly<Record<DeviceDestination, string>> = {
  today: '/',
  explore: '/explorar',
  toWatch: '/para-ver',
  sessions: '/sessoes',
  friends: '/amigos',
  you: '/voce',
}

/** The route that draws each tab's page (app/(abas)/(raiz)). */
const TAB_ROUTES: Readonly<Record<string, string>> = {
  '/': 'index',
  '/explorar': 'explorar',
  '/sessoes': 'sessoes/index',
  '/amigos': 'amigos',
  '/voce': 'voce/index',
}
export const TAB_ROUTE_NAMES = Object.values(TAB_ROUTES)

/** A title's routes in the stack of her shell's pages. */
const TITLE_ROUTES: readonly string[] = ['filme/[id]', 'serie/[id]']

/** Whether the page at `at` of the stack has a title right over it (#4871).
 * A page over that title changes nothing for it: it would be laid out again
 * when she came back to the title, which still covers it. */
export const isUnderTitle = (names: readonly string[], at: number) =>
  TITLE_ROUTES.includes(names[at + 1] ?? '')

/** Where a page still on its way goes, as far as its skeleton knows: the
 * title page, or the tab it lights. */
export function openingPath({
  shape,
  shelves,
  tab,
}: {
  shape?: PageShape
  shelves?: boolean
  tab?: DeviceDestination
}) {
  if (shape === 'film') return '/filme/$id'
  if (shelves) return '/'
  return tab && TAB_PATHS[tab]
}

/** A page a link asks for. */
export type Place =
  | {
      page:
        | 'today'
        | 'search'
        | 'sessions'
        | 'ask'
        | 'you'
        | 'friends'
        | 'toWatch'
        | 'downloads'
        /** Back from the browser, where she connected one (#4231). */
        | 'services'
    }
  /** Explorar, with the filters of the link (#2868). */
  | { page: 'explore'; filters?: Record<string, string> }
  /** `season`: the one a show's page opens on (#4085). */
  | { page: 'title'; id: string; show: boolean; season?: number }
  /** The page of a studio, a country or a language (#3818), with the filters
   * of the link. */
  | { page: 'facet'; facet: Facet; filters?: Record<string, string> }
  /** The page of a person (#4518), with the filters of the link. */
  | { page: 'name'; id: string; filters?: NameSearch }
  | { page: 'session'; id: string }
  /** A site page the app has none for: the browser opens it (#2788). */
  | { page: 'site'; path: string }
  /** Conectar celular's QR (#3038): the TV's code, spent once she is in. */
  | { page: 'control'; code: string }

const SITES = new Set(['finder.temestudo.cloud', 'cinema.temestudo.cloud'])

const PAGES: Readonly<Record<string, Place>> = {
  '': { page: 'today' },
  explorar: { page: 'explore' },
  buscar: { page: 'search' },
  sessoes: { page: 'sessions' },
  voce: { page: 'you' },
  amigos: { page: 'friends' },
  'para-ver': { page: 'toWatch' },
  downloads: { page: 'downloads' },
}

/** The path and the query of a link to the site, a `finder://` link or a
 * bare path. Parsed by hand: React Native's URL lacks most of the standard
 * one. */
function linkParts(link: string) {
  const match =
    /^(?:(https):\/\/([^/?#]+)|(finder):\/)?(\/[^?#]*)?(?:\?([^#]*))?/.exec(
      link,
    )
  if (!match?.[0]) return null
  const [, https, host, finder, pathname = '/', query = ''] = match
  if (https) return SITES.has(host.toLowerCase()) ? { pathname, query } : null
  // finder://filme/tt… : the host is the first part of the path.
  return finder || link.startsWith('/') ? { pathname, query } : null
}

/** The parts of a path; null when one has a malformed escape (#2868). */
function pathParts(pathname: string) {
  try {
    return pathname.split('/').filter(Boolean).map(decodeURIComponent)
  } catch {
    return null
  }
}

/** Explorar or Buscar with what the link asks for, or the browser when the
 * app cannot show all of it (#2868). `/buscar?q=` is Explorar's search, as
 * on the site. */
function catalogPlace(page: 'explore' | 'search', query: string): Place {
  const filters = linkFilters(query, page === 'search' ? 'q' : undefined)
  if (!filters) return { page: 'site', path: PAGE_PATHS[page] + '?' + query }
  return Object.keys(filters).length ? { page: 'explore', filters } : { page }
}

const FACETS = Object.fromEntries(
  Object.entries(FACET_PARAM).map(([kind, path]) => [path, kind]),
)

/** The page of a studio, a country or a language, or the browser when the app
 * cannot show all the link asks for. */
function facetPlace(kind: string, id: string, query: string): Place | null {
  const facet = facetOf({ kind, id })
  if (!facet) return null
  if (!query) return { page: 'facet', facet }
  const filters = facetLinkFilters(query)
  return filters
    ? { page: 'facet', facet, filters }
    : { page: 'site', path: facetHref(facet) + '?' + query }
}

/** The page of a person. */
function namePlace(id: string, query: string): Place | null {
  if (!isNameId(id)) return null
  const filters = nameLinkFilters(query)
  return Object.keys(filters).length
    ? { page: 'name', id, filters }
    : { page: 'name', id }
}

function controlPlace(query: string): Place | null {
  const code = query.replace(/^codigo=/, '')
  return query !== code && isTvCode(code) ? { page: 'control', code } : null
}

/** The page a link opens (#2755): the site's paths, from the site, from a
 * `finder://` link or from the router. The player's, the guest's and the
 * pairing's `finder://` links keep their own handlers. */
export function linkPlace(link: string): Place | null {
  const qr = readFinderQr(link, 'https://' + LINK_HOST)
  if (qr?.kind === 'control') return { page: 'control', code: qr.code }
  const parts = linkParts(link)
  const path = parts && pathParts(parts.pathname)
  if (!path) return null
  const [first = '', second, ...rest] = path
  if (rest.length > 1) return null
  const [sub] = rest
  if (second === undefined) {
    if (first === 'controle') return controlPlace(parts.query)
    const place = PAGES[first] ?? null
    return place?.page === 'explore' || place?.page === 'search'
      ? catalogPlace(place.page, parts.query)
      : place
  }
  if (first === 'voce' && second === 'servicos' && sub === undefined)
    return { page: 'services' }
  // The filters have no link of their own: Explorar, where they open.
  if (first === 'explorar' && second === 'filtros') return { page: 'explore' }
  if (first === 'filme' || first === 'serie') {
    if (!/^tt\d{7,10}$/.test(second)) return null
    const prefix = '/' + first + '/' + second
    // The lists a title is in live only on the site.
    if (sub === 'listas') return { page: 'site', path: prefix + '/listas' }
    if (sub !== undefined) return null
    const show = first === 'serie'
    const season =
      show && /(?:^|&)temporada=([1-9]\d{0,3})(?:&|$)/.exec(parts.query)
    return {
      page: 'title',
      id: second,
      show,
      ...(season && { season: Number(season[1]) }),
    }
  }
  const kind = Object.hasOwn(FACETS, first) && FACETS[first]
  if (kind)
    return sub === undefined ? facetPlace(kind, second, parts.query) : null
  if (!/^[\w-]+$/.test(second)) return null
  if (first === 'nome')
    return sub === undefined ? namePlace(second, parts.query) : null
  if (first !== 'sessoes') return null
  if (second === 'nova') return sub === undefined ? { page: 'ask' } : null
  // Contar como foi is on the app's Sessão; Editar o pedido only on the site.
  if (sub === undefined || sub === 'contar')
    return { page: 'session', id: second }
  if (sub === 'pedido')
    return { page: 'site', path: '/sessoes/' + second + '/pedido' }
  return null
}

const PAGE_PATHS: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(PAGES).map(([path, { page }]) => [page, '/' + path]),
)

/** The site path of a page, without Explorar's filters. */
export function placePath(place: Place) {
  switch (place.page) {
    case 'title':
      return (place.show ? '/serie/' : '/filme/') + place.id
    case 'facet':
      return facetHref(place.facet)
    case 'name':
      return '/nome/' + place.id
    case 'site':
      return place.path
    // Without its code.
    case 'control':
      return '/controle'
    case 'session':
      return '/sessoes/' + encodeURIComponent(place.id)
    case 'ask':
    case 'services':
      return PATHS[place.page]
    default:
      return PAGE_PATHS[place.page]
  }
}

/** The pages outside her shell: each one starts her history over. */
const OUTSIDE = /^\/(entrar|parear|perfis|downloads)(\/|$)/

/** Whether a path's page stands in her shell: Explorar's filters cover it
 * (#2770). */
export const inShellPath = (path: string) =>
  !OUTSIDE.test(path) && !path.startsWith(FILTERS_PATH) && path !== REMOTE_PATH

const decoded = (path: string) => {
  try {
    return decodeURIComponent(path)
  } catch {
    // A stray `%` is part of the name.
    return path
  }
}

/** Whether the router is at `path`: it says where it is decoded. */
export const samePath = (path: string, pathname: string) =>
  decoded(path) === decoded(pathname)

/** How the router reaches the path of the page she sees (#2755): a page she
 * came through is gone back to, kept as she left it (its scroll, Explorar's
 * results), and a new one goes on top. */
export function routeMove(
  stack: readonly string[],
  path: string,
): { move: 'stay' | 'push' | 'pop' | 'reset'; stack: string[] } {
  const top = stack.at(-1)
  if (top === path) return { move: 'stay', stack: [...stack] }
  if (!top || OUTSIDE.test(top) || OUTSIDE.test(path))
    return { move: 'reset', stack: [path] }
  const at = stack.indexOf(path)
  if (at >= 0) return { move: 'pop', stack: stack.slice(0, at + 1) }
  return { move: 'push', stack: [...stack, path] }
}

/** How the phone's router reaches a path (#3416): the pages of her tabs stand
 * side by side under every other one, so a tab is gone to as she left it and
 * the pages opened from the last one go. Any other page, as `routeMove`. */
export function tabMove(
  stack: readonly string[],
  path: string,
): { move: ReturnType<typeof routeMove>['move'] | 'tab'; stack: string[] } {
  const at = stack.findIndex((each) => Object.hasOwn(TAB_ROUTES, each))
  if (at < 0 || !Object.hasOwn(TAB_ROUTES, path) || stack.at(-1) === path)
    return routeMove(stack, path)
  return { move: 'tab', stack: [...stack.slice(0, at), path] }
}

type RouterState = {
  type?: string
  key?: string
  routes: readonly { key?: string; name: string; state?: object }[]
}

/** What puts the title of `path` over the pages of her shell, as `router.push`
 * does, for a dispatch that skips the router's queue (#4871). None for any
 * other page, and when her shell is not the one on top. */
export function titlePush(
  state: RouterState & { index?: number },
  path: string,
) {
  const [, kind, id] = /^\/(filme|serie)\/([\w-]+)$/.exec(path) ?? []
  const shell = state.routes[state.index ?? -1]
  const pages = shell?.state as RouterState | undefined
  if (!id || shell?.name !== '(abas)' || pages?.type !== 'stack' || !pages.key)
    return undefined
  const payload = { name: `${kind}/[id]`, params: { id } }
  return { type: 'PUSH', payload, target: pages.key }
}

/** The router's state on the tab of `path`, without the pages over it; none
 * when the router does not have her tabs. The other tabs stay in it. */
export function tabState<S extends RouterState>(
  state: S,
  path: string,
): S | undefined {
  const { routes } = state
  if (state.type === 'tab') {
    const name = TAB_ROUTES[path]
    if (!name) return undefined
    const at = routes.findIndex((route) => route.name === name)
    // The state has only the tabs she has been to.
    const all = at < 0 ? [...routes, { key: `${name}-tab`, name }] : routes
    const index = at < 0 ? routes.length : at
    const history = [{ type: 'route', key: all[index]!.key }]
    return { ...state, routes: all, index, history }
  }
  for (let index = routes.length - 1; index >= 0; index--) {
    const route = routes[index]!
    const tabs = route.state && tabState(route.state as RouterState, path)
    if (tabs)
      return {
        ...state,
        routes: [...routes.slice(0, index), { ...route, state: tabs }],
        index,
      }
  }
  return undefined
}
