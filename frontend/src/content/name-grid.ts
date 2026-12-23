import type { NameFilm, NamePage, NameRole } from '@filmes/engine'

// The name page's grid (#3179): what its address keeps, and the titles it shows. The route validates its search with
// this, in the entry chunk, so nothing here imports more than types.

/** The orders the grid has; the newest first is the default, never written. */
const NAME_ORDERS = ['ano', 'votos'] as const
export type NameOrder = (typeof NAME_ORDERS)[number]

/** The name page's query: the roles that filter it, by comma (`papel=direcao,elenco`), and its order. */
export type NameSearch = {
  readonly papel?: string
  readonly ordem?: Exclude<NameOrder, 'ano'>
}

/** Each role in the address. */
const ROLE_PARAMS = {
  director: 'direcao',
  writer: 'roteiro',
  cast: 'elenco',
  cinematography: 'fotografia',
  producer: 'producao',
} as const satisfies Record<NameRole, string>

const ALL_ROLES = Object.keys(ROLE_PARAMS) as NameRole[]

/** The roles of the address, in the page's order. */
export const rolesOn = ({ papel }: NameSearch): NameRole[] => {
  const on = papel?.split(',') ?? []
  return ALL_ROLES.filter((role) => on.includes(ROLE_PARAMS[role]))
}

/** The query with `roles` on: none of them, every title. */
const withRoles = (
  { papel: _was, ...rest }: NameSearch,
  roles: readonly NameRole[],
): NameSearch =>
  roles.length === 0
    ? rest
    : { ...rest, papel: roles.map((role) => ROLE_PARAMS[role]).join(',') }

/** The query with `role` turned on, or off when it was on. */
export const toggleRole = (search: NameSearch, role: NameRole): NameSearch => {
  const on = rolesOn(search)
  return withRoles(
    search,
    ALL_ROLES.filter((one) => (one === role) !== on.includes(one)),
  )
}

/** The query in `order`. */
export const inOrder = (
  { ordem: _was, ...rest }: NameSearch,
  order: NameOrder,
): NameSearch => (order === 'ano' ? rest : { ...rest, ordem: order })

/** The query of an address: what it does not know is dropped. */
export const nameGridSearch = (raw: Record<string, unknown>): NameSearch =>
  inOrder(
    withRoles(
      {},
      rolesOn({ papel: typeof raw.papel === 'string' ? raw.papel : '' }),
    ),
    raw.ordem === 'votos' ? 'votos' : 'ano',
  )

/** The page of the name `id` with `search`. */
export const nameHref = (id: string, { papel, ordem }: NameSearch) => {
  const query = [papel && `papel=${papel}`, ordem && `ordem=${ordem}`]
    .filter(Boolean)
    .join('&')
  return `/nome/${encodeURIComponent(id)}${query && `?${query}`}`
}

/** The newest first, films without a year last; the most voted, then the
 * id, tie: the engine's order of each role, over all of them. */
const newestFirst = (a: NameFilm, b: NameFilm) =>
  (a.year === null ? 1 : 0) - (b.year === null ? 1 : 0) ||
  (b.year ?? 0) - (a.year ?? 0) ||
  b.votes - a.votes ||
  (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

/** The titles the grid shows for `search`, each once. The roles that are on
 * add up; with none on that the name has, every title. */
export function nameTitles(
  page: NamePage,
  search: NameSearch = {},
): NameFilm[] {
  const on = rolesOn(search)
  const chosen = page.roles.filter(({ role }) => on.includes(role))
  const shown = chosen.length > 0 ? chosen : page.roles
  const titles = new Map(
    shown.flatMap(({ films }) => films.map((film) => [film.id, film] as const)),
  )
  const newest = [...titles.values()].toSorted(newestFirst)
  return search.ordem === 'votos'
    ? newest.toSorted((a, b) => b.votes - a.votes)
    : newest
}

/** The posters the page brings with it, of its first titles; the grid asks
 * for the others as it nears them. */
const FIRST_POSTERS = 12

export const firstTitleIds = (page: NamePage): readonly string[] =>
  nameTitles(page)
    .slice(0, FIRST_POSTERS)
    .map((film) => film.id)
