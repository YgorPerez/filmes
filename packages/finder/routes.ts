// The app's pages on the site's paths (#2755, map #2752): Expo Router
// holds the path of the page she sees, and a link to a path opens it.

type Shown = {
  kind: string
  id?: string
  person?: string
  section?: string
  film?: { id: string; kind?: string }
  search?: { query?: string; filters?: unknown }
}

/** Her pages under Você that the TV and the avatar menu open. */
const SECTIONS: Readonly<Record<string, string>> = {
  history: 'historico',
  lists: 'listas',
  preview: 'perfil',
  friends: 'amigos',
  taste: 'meu-gosto',
  stats: 'estatisticas',
  review: 'retrospectiva',
}

/** One path a page has, whatever it holds. */
const PATHS: Readonly<Record<string, string>> = {
  sessions: '/sessoes',
  you: '/voce',
  menu: '/voce',
  friends: '/amigos',
  accounts: '/voce/contas',
  device: '/voce/aparelho',
  import: '/voce/importar',
  site: '/voce/no-site',
  administration: '/voce/administrar',
  downloads: '/downloads',
  login: '/entrar',
  pair: '/parear',
  profiles: '/perfis',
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
          (screen.film.kind === 'show' ? '/serie/' : '/filme/') + screen.film.id
        )
      if (screen.search)
        return television && !screen.search.filters ? '/buscar' : '/explorar'
      return '/'
    case 'session':
      return '/sessoes/' + screen.id
    case 'library':
    case 'unlock':
      return '/downloads/' + screen.person
    case 'social':
      return '/voce/' + (SECTIONS[screen.section ?? ''] ?? 'perfil')
    default:
      return PATHS[screen.kind]
  }
}

/** A page a link asks for. */
export type Place =
  | {
      page:
        | 'today'
        | 'explore'
        | 'search'
        | 'sessions'
        | 'you'
        | 'friends'
        | 'downloads'
    }
  | { page: 'title'; id: string; show: boolean }
  | { page: 'name'; id: string }
  | { page: 'session'; id: string }

const SITES = new Set(['finder.temestudo.cloud', 'cinema.temestudo.cloud'])

const PAGES: Readonly<Record<string, Place>> = {
  '': { page: 'today' },
  explorar: { page: 'explore' },
  buscar: { page: 'search' },
  sessoes: { page: 'sessions' },
  voce: { page: 'you' },
  amigos: { page: 'friends' },
  downloads: { page: 'downloads' },
}

/** The path of a link to the site, a `finder://` link or a bare path,
 * without the query. Parsed by hand: React Native's URL lacks most of the
 * standard one. */
function linkPathname(link: string) {
  const match = /^(?:(https):\/\/([^/?#]+)|(finder):\/)?(\/[^?#]*)?/.exec(link)
  if (!match?.[0]) return null
  const [, https, host, finder, pathname = '/'] = match
  if (https) return SITES.has(host.toLowerCase()) ? pathname : null
  // finder://filme/tt… : the host is the first part of the path.
  return finder || pathname.startsWith('/') ? pathname : null
}

/** The page a link opens (#2755): the site's paths, from the site, from a
 * `finder://` link or from the router. The player's, the guest's and the
 * pairing's `finder://` links keep their own handlers. */
export function linkPlace(link: string): Place | null {
  const pathname = linkPathname(link)
  if (pathname === null) return null
  const [first = '', second, ...rest] = pathname
    .split('/')
    .filter(Boolean)
    .map(decodeURIComponent)
  if (rest.length) return null
  if (second === undefined) return PAGES[first] ?? null
  if ((first === 'filme' || first === 'serie') && /^tt\d{7,10}$/.test(second))
    return { page: 'title', id: second, show: first === 'serie' }
  if (!/^[\w-]+$/.test(second)) return null
  if (first === 'nome') return { page: 'name', id: second }
  if (first === 'sessoes') return { page: 'session', id: second }
  return null
}

const PAGE_PATHS: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(PAGES).map(([path, { page }]) => [page, '/' + path]),
)

/** The site path of a page. */
export function placePath(place: Place) {
  switch (place.page) {
    case 'title':
      return (place.show ? '/serie/' : '/filme/') + place.id
    case 'name':
      return '/nome/' + encodeURIComponent(place.id)
    case 'session':
      return '/sessoes/' + encodeURIComponent(place.id)
    default:
      return PAGE_PATHS[place.page]
  }
}

/** The path the router opens for a link; none for a link it leaves to
 * another handler. */
export function linkRoute(link: string) {
  const place = linkPlace(link)
  return place && placePath(place)
}

/** The pages outside her shell: each one starts her history over. */
const OUTSIDE = /^\/(entrar|parear|perfis|downloads)(\/|$)/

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

/** Her history after a path the router took itself: a link, or the
 * system's Back. */
export function routeSeen(stack: readonly string[], path: string) {
  return routeMove(stack, path).stack
}
