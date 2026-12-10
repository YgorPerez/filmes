import type { NamePage, NameRoleFilms } from '@filmes/engine'

// The name page's shelves (#1368): each role's newest films, as posters,
// over the one list of them all. The engine gives each role's films newest
// first, films without a year last.

/** How many films a role's shelf shows. */
const SHELF_FILMS = 6

/** A role's shelf: its newest films. */
export const shelfOf = (role: NameRoleFilms) => role.films.slice(0, SHELF_FILMS)

/** Whether a role has more films than its shelf shows. */
export const hasMore = (role: NameRoleFilms) => role.films.length > SHELF_FILMS

/** The films of every shelf, each once: the posters to ask TMDB for. */
export const shelfFilmIds = (page: NamePage): readonly string[] => [
  ...new Set(page.roles.flatMap((role) => shelfOf(role).map((f) => f.id))),
]
