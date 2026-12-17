import type { NameFilm, NamePage, NameRole } from '@filmes/engine'
import { linkPreview, type CardImage } from './link-preview'

// The name page's link preview (#1996, map #1993): what WhatsApp shows of `/nome/<QID>`. Her photo from TMDB (her
// initials without one), her name, her main role (the one with most films) and that role's three most-voted films,
// with "Direção de A, B e C · 12 filmes" under it. Only the Catálogo and TMDB, never anything of the Pessoa who
// shares the link (ADR 0015). The page's `head` and the card's route (`/cartao/nome/<QID>.jpg`) build it from the
// same read, so `shows` hashes the same on both: the server builds it with the page's read (`platform/film-page.ts`),
// and the head only writes it, so none of this reaches the browser's entry chunk.

/** How many films the card shows as posters. */
const CARD_FILMS = 3

/** Each role as the card says it, and as the description opens it. */
const ROLES = {
  director: { label: 'Direção', of: 'Direção de' },
  writer: { label: 'Roteiro', of: 'Roteiro de' },
  cast: { label: 'Elenco', of: 'No elenco de' },
  cinematography: { label: 'Fotografia', of: 'Fotografia de' },
  producer: { label: 'Produção', of: 'Produção de' },
} as const satisfies Record<NameRole, { label: string; of: string }>

/** The role with most films; on a tie, the first in the page's order. */
const mainRole = (page: NamePage) =>
  page.roles.reduce<NamePage['roles'][number] | null>(
    (best, role) =>
      best === null || role.films.length > best.films.length ? role : best,
    null,
  )

/** A role's most-voted films, the most first. */
const mostVoted = (films: ReadonlyArray<NameFilm>) =>
  films
    .map((film, at) => ({ film, at }))
    .sort((a, b) => b.film.votes - a.film.votes || a.at - b.at)
    .slice(0, CARD_FILMS)
    .map(({ film }) => film)

/** The films the card shows: their posters are what the page asks TMDB. */
export const nameCardFilmIds = (page: NamePage): readonly string[] => {
  const role = mainRole(page)
  return role === null ? [] : mostVoted(role.films).map((film) => film.id)
}

/** "A, B e C". */
const listed = (items: readonly string[]) =>
  items.length < 2
    ? (items[0] ?? '')
    : `${items.slice(0, -1).join(', ')} e ${items.at(-1)}`

const filmsText = (count: number) =>
  `${count.toLocaleString('pt-BR')} ${count === 1 ? 'filme' : 'filmes'}`

/** TMDB's photo and posters, larger than the page's w185: the card draws
 * the photo 280 wide and each poster 180. */
const cardPhoto = (photo: string) => photo.replace('/w185/', '/h632/')
const cardPoster = (poster: string | null | undefined) =>
  poster ? poster.replace('/w185/', '/w342/') : null

/** What the name's card draws. */
export interface NameCardShows {
  readonly revision: 1
  readonly name: string
  /** The TMDB photo, or null for the initials. */
  readonly photo: string | null
  /** "Direção · 12 filmes"; null when the name has no film. */
  readonly role: string | null
  readonly films: ReadonlyArray<{
    readonly id: string
    readonly title: string
    readonly poster: string | null
  }>
}

/** The name page's preview: what `linkPreview` takes. */
export interface NamePreview {
  readonly path: string
  readonly title: string
  readonly description: string
  readonly card: CardImage & { readonly shows: NameCardShows }
}

/** The name's card, its title and its description, from what the page
 * read and the posters of its films (by id; a missing one is the spine). */
export const namePreview = (
  page: NamePage,
  covers: Readonly<Record<string, string | null>>,
): NamePreview => {
  const role = mainRole(page)
  const films = role === null ? [] : mostVoted(role.films)
  const count = role === null ? '' : filmsText(role.films.length)
  return {
    path: `/nome/${encodeURIComponent(page.id)}`,
    title: page.name,
    description:
      role === null
        ? `${page.name} no Catálogo do Finder`
        : `${ROLES[role.role].of} ${listed(films.map((f) => f.title))} · ${count}`,
    card: {
      path: `/cartao/nome/${encodeURIComponent(page.id)}.jpg`,
      shows: {
        revision: 1,
        name: page.name,
        photo: page.person?.photo ? cardPhoto(page.person.photo) : null,
        role: role === null ? null : `${ROLES[role.role].label} · ${count}`,
        films: films.map((film) => ({
          id: film.id,
          title: film.title,
          poster: cardPoster(covers[film.id]),
        })),
      },
    },
  }
}

/** The page's tags (`linkPreview`), for its loader; `origin` is the
 * site's. */
export const namePreviewMeta = (origin: string, preview: NamePreview) =>
  linkPreview({ origin, ...preview })
