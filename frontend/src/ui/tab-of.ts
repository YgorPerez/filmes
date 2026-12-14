import type { Tab } from './ds/tab-bar'

// Which of the four tabs (#987, map #985) each address belongs to: the tab
// the bar marks while the page is open. Every screen of the app is under
// one of them, at most two taps from its landing; the PR of #987 lists
// them all. Client-safe: the shell reads it on every page.

/** Where each tab leads: Hoje is the home; the other three are the
 * landings that list what lives under them. */
export const TAB_HREFS: Readonly<Record<Tab, string>> = {
  today: '/',
  explore: '/explorar',
  friends: '/amigos',
  you: '/voce',
}

const under = (path: string, root: string) =>
  path === root || path.startsWith(`${root}/`)

/** The address roots of each tab. A Pessoa's pages are Amigos' (the
 * Pessoas the Dono watches with), but her own (`/pessoas/<ela>`, her
 * Perfil at `/u/<ela>`) are Você's. */
const ROOTS: readonly [Tab, readonly string[]][] = [
  ['today', ['/sessoes', '/como-foi', '/feedback', '/prateleiras']],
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
  ['friends', ['/amigos', '/feed', '/pessoas', '/u']],
  [
    'you',
    [
      '/voce',
      '/meu-gosto',
      '/diario',
      '/historico',
      '/listas',
      '/estatisticas',
      '/casas',
      '/trakt',
      '/operacoes',
      '/creditos',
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
