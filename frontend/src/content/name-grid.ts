import type { NameFilm, NamePage, NameRole } from '@filmes/engine'
import { ofKinds, type KindFields } from '@filmes/finder/kind-choices'
import type { NameSearch } from '@filmes/finder/name-search'

// The name page's grid (#3179): the roles its address asks for, and the titles it shows. What a press on a filter
// leads to is the app's too (`packages/finder/name-page.ts`).

/** Each role in the address. */
const ROLE_PARAMS = {
  director: 'direcao',
  writer: 'roteiro',
  cast: 'elenco',
  cinematography: 'fotografia',
  producer: 'producao',
  originalAuthor: 'autoria',
  editor: 'montagem',
  casting: 'producao-de-elenco',
  productionDesigner: 'direcao-de-arte',
  costumeDesigner: 'figurino',
  crew: 'equipe',
  music: 'musica',
} as const satisfies Record<NameRole, string>

const ALL_ROLES = Object.keys(ROLE_PARAMS) as NameRole[]

/** `role`, as the address says it. */
export const roleParam = (role: NameRole) => ROLE_PARAMS[role]

/** The roles of the address, in the page's order. */
const rolesOn = ({ papel }: NameSearch): NameRole[] => {
  const on = papel?.split(',') ?? []
  return ALL_ROLES.filter((role) => on.includes(ROLE_PARAMS[role]))
}

/** The query with `kinds` on, the rest as it is. */
export const withKinds = (
  { tipo: _in, 'sem-tipo': _out, ...rest }: NameSearch,
  kinds: KindFields,
): NameSearch => ({ ...kinds, ...rest })

/** The page of the name `id` with `search`. */
export const nameHref = (id: string, search: NameSearch) => {
  const query = (['tipo', 'sem-tipo', 'papel', 'ordem'] as const)
    .flatMap((key) => (search[key] ? [`${key}=${search[key]}`] : []))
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
 * add up; with none on that the name has, every title. The kinds cut what
 * is left (#3189). */
export function nameTitles(
  page: NamePage,
  search: NameSearch = {},
): NameFilm[] {
  const on = new Set(rolesOn(search))
  const chosen = page.roles.filter(({ role }) => on.has(role))
  const shown = chosen.length > 0 ? chosen : page.roles
  const titles = new Map(
    shown.flatMap(({ films }) => films.map((film) => [film.id, film] as const)),
  )
  const newest = ofKinds([...titles.values()], search).toSorted(newestFirst)
  return search.ordem === 'votos'
    ? newest.toSorted((a, b) => b.votes - a.votes)
    : newest
}

/** The posters the page brings with it, of its first titles; the grid asks
 * for the others as it nears them. */
export const FIRST_POSTERS = 12
