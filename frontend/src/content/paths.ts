// Where Meu gosto and the Pessoas' screens live since the layout pass (#219,
// map #218): Meu gosto is the logged-in Dono's own Pessoa page, with her
// Notas, import and queue under it; the export is a download from the
// Notas section of any Pessoa's page (#222). The Sessões' are in
// `session-paths.ts`.
// The old paths (`/notas`, `/fila`, `/exportar`, `/importar`, `/feedback`)
// redirect here (`moved.ts`). Shared by the pages and the server routes that answer a
// form. Client-safe.

const slug = (value: string) => encodeURIComponent(value)

/** What the Estatísticas and the Retrospectiva count (#629): the films,
 * the Séries de TV, or both. */
export type StatsKind = 'films' | 'shows' | 'all'

/** The address word of each kind; the films are the page without one. */
export const KIND_PARAM: Readonly<Record<StatsKind, string | null>> = {
  films: null,
  shows: 'series',
  all: 'tudo',
}

/** `?ano=2025&tipo=series`, the parts that are not the default. */
const query = (year: number | null, kind: StatsKind) => {
  const parts = [
    year === null ? null : `ano=${year}`,
    KIND_PARAM[kind] === null ? null : `tipo=${KIND_PARAM[kind]}`,
  ].filter((part) => part !== null)
  return parts.length === 0 ? '' : `?${parts.join('&')}`
}

/** The example `/entrar` links to (#1178): a made-up night's Cartaz, open
 * to anyone (`routes/exemplo.tsx`). */
export const EXAMPLE_PATH = '/exemplo'

export const MY_TASTE = '/meu-gosto'
export const RATINGS_PATH = `${MY_TASTE}/notas`
export const QUEUE_PATH = `${MY_TASTE}/fila`

/** The home with her Prateleiras drawn by the server (#1280): the
 * browser without the script cannot take them streamed in. */
export const SHELVES_NOW_PATH = '/?prateleiras=agora'

/** The path whose tab the bar marks: another Pessoa's queue (`?de=`,
 * from her import page) is hers, under Pessoas, though its address is
 * Meu gosto's (#348). */
export const tabPath = (
  pathname: string,
  search: { readonly de?: unknown },
  viewer: string,
) =>
  pathname === QUEUE_PATH &&
  typeof search.de === 'string' &&
  search.de !== viewer
    ? '/pessoas'
    : pathname

/** A Pessoa's page: Meu gosto when she is the Dono logged in (`self`). */
export const personPath = (person: string, self: boolean) =>
  self ? MY_TASTE : `/pessoas/${slug(person)}`

/** A Pessoa's import page, under her page. */
export const importsPath = (person: string, self: boolean) =>
  `${personPath(person, self)}/importar`

/** Levar daqui (#1421): her files for other apps and the send to her
 * Trakt, apart from the import, under her page. */
export const exportPath = (person: string, self: boolean) =>
  `${personPath(person, self)}/levar`

/** Her Estatísticas (#620), the Dono's own too; with a year, its tab
 * (#621). */
export const statsPath = (
  person: string,
  year: number | null = null,
  kind: StatsKind = 'films',
) => `/pessoas/${slug(person)}/estatisticas${query(year, kind)}`

/** Her Retrospectiva of a year (#624); with a kind, its switch (#629). */
export const yearInReviewPath = (
  person: string,
  year: number,
  kind: StatsKind = 'films',
) => `/pessoas/${slug(person)}/retrospectiva/${year}${query(null, kind)}`

/** `?como=` of her own Perfil in the follower's view (#1683, map #1676),
 * "Como os outros me veem". */
export const AS_FOLLOWER = 'seguidor'

/** `/u/<handle>?como=seguidor`: her Perfil as one of her followers sees
 * it. */
export const followerViewPath = (handle: string) =>
  `/u/${encodeURIComponent(handle)}?como=${AS_FOLLOWER}`

/** Her watched mark of a film (#1678, #1682): her Notas and nights of it,
 * with its Curtidas and comments. */
export const watchedFilmPath = (handle: string, film: string) =>
  `/u/${encodeURIComponent(handle)}/viu/${encodeURIComponent(film)}`

/** Her Estatísticas on her Perfil (#627); with a year, its tab. */
export const publicStatsPath = (
  handle: string,
  year: number | null = null,
  kind: StatsKind = 'films',
) => `/u/${slug(handle)}/estatisticas${query(year, kind)}`

/** Her Retrospectiva of a year on her Perfil (#627). */
export const publicYearInReviewPath = (
  handle: string,
  year: number,
  kind: StatsKind = 'films',
) => `/u/${slug(handle)}/retrospectiva/${year}${query(null, kind)}`

/** Her Retrospectiva's share image (#628): the link's preview (`og`) or a
 * phone's story. */
export const publicYearInReviewImagePath = (
  handle: string,
  year: number,
  format: 'og' | 'story',
) =>
  `${publicYearInReviewPath(handle, year)}/imagem.png${format === 'story' ? '?formato=story' : ''}`

/** Her taste beside another Pessoa's (#622). */
export const comparePath = (person: string, other: string) =>
  `/pessoas/${slug(person)}/comparar/${slug(other)}`

/** The download of her Notas as the IMDb CSV. */
export const imdbCsvPath = (person: string) =>
  `/exportar/imdb.csv?pessoa=${slug(person)}`

/** "Baixar meus dados" (#605): the ZIP of everything her Conta holds. */
export const MY_DATA_ZIP = '/meus-dados.zip'

/** The download of her Notas and Já vistos as the CSV Letterboxd imports. */
export const letterboxdCsvPath = (person: string) =>
  `/exportar/letterboxd.csv?pessoa=${slug(person)}`

/** Her current Watchlist as the CSV Letterboxd's watchlist imports
 * (#1301). */
export const letterboxdWatchlistCsvPath = (person: string) =>
  `/exportar/letterboxd-watchlist.csv?pessoa=${slug(person)}`

/** One of her Listas as the CSV Letterboxd's list import reads (#1301). */
export const letterboxdListCsvPath = (list: string) =>
  `/exportar/letterboxd-lista.csv?lista=${encodeURIComponent(list)}`

/** The Estatísticas of a group of Pessoas (#623): the Sessions they were
 * all in. */
export const groupStatsPath = (people: ReadonlyArray<string>) =>
  `/estatisticas/grupo?p=${people.map(slug).join(',')}`

/** The Retrospectiva of a group's year (#625): the Sessions they were
 * all in. */
export const groupYearInReviewPath = (
  people: ReadonlyArray<string>,
  year: number,
) => `/estatisticas/retrospectiva/${year}?p=${people.map(slug).join(',')}`

/** The Retrospectiva of a Casa's year (#625): its own Sessions. */
export const householdYearInReviewPath = (household: string, year: number) =>
  `/casas/${slug(household)}/retrospectiva/${year}`

/** A title's page (#472, #529): a film's under `/filme`, a Série de TV's
 * under `/serie`. */
export const titlePath = (id: string, kind: 'film' | 'show') =>
  `/${kind === 'show' ? 'serie' : 'filme'}/${slug(id)}`
/** Every public Lista a title is in (#1174); with a page after the
 * first. */
export const titleListsPath = (id: string, kind: 'film' | 'show', page = 1) =>
  `${titlePath(id, kind)}/listas${page > 1 ? `?pagina=${page}` : ''}`
/** `?pagina=` of that page: 1 and up, 1 for anything else. */
export const listsPage = (value: unknown): number => {
  const page = Number(value)
  return Number.isInteger(page) && page >= 1 ? page : 1
}
/** Her Diário (#593): the entries, and the form that registers a film. */
export const DIARY_PATH = '/diario'

/** Where the Diário's forms post. */
export const DIARY_SEND_PATH = `${DIARY_PATH}/enviar`
