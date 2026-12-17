import {
  filmCovers,
  listGet,
  publicProfile,
  type FilmListJson,
  type Outcome,
  type PublicProfile,
} from '@filmes/engine'
import { linkPreview, type CardImage, type Meta } from '#/ui/link-preview'
import { shortDate } from '#/ui/dates'
import { PROFILE } from '#/ui/social-labels'
import type { ProfileCardShows } from '#/ui/ds/profile-link-card'
import type { ListCardShows } from '#/ui/ds/list-link-card'
import { appEngine, logEngineError } from './engine'

// The link preview of a Perfil and of a public Lista (#1999, map #1993, ADR 0015): their titles, descriptions and
// cards, read as a visitor, with no viewer and no Conta, so the Visibilidade decides as it does for a bot. A closed
// Perfil, a private Lista, a Bloqueio or an Oculto item is `not_found` for a visitor: the page keeps the site's default
// tags and the card route draws the default card, and nothing of the item goes in. Server only.

/** A preview: what `linkPreview` writes, and the card it draws. */
export interface SocialPreview<Shows> {
  readonly title: string
  readonly description: string
  readonly card: CardImage & { readonly shows: Shows }
}

/** What the cards and the descriptions say. */
const COPY = {
  favorites: (titles: readonly string[]) =>
    `Favoritos: ${
      titles.length === 1
        ? titles[0]
        : `${titles.slice(0, -1).join(', ')} e ${titles.at(-1)}`
    }`,
  listOf: (name: string) => `Uma Lista de ${name}`,
  films: (n: number) =>
    `${n.toLocaleString('pt-BR')} ${n === 1 ? 'filme' : 'filmes'}`,
  ranked: 'numerada',
} as const

/** Bump when a drawing changes and its data does not. */
const REVISION = 1

/** How many posters a Lista's card shows. */
export const LIST_POSTERS = 5

/** A description's length at most: a Lista's own words can be long. */
const DESCRIPTION = 200

/** `text` cut to `DESCRIPTION` letters, with "…" when it goes on. */
const cut = (text: string) =>
  text.length <= DESCRIPTION
    ? text
    : `${text.slice(0, DESCRIPTION - 1).trimEnd()}…`

/** A film on a card: its title and poster. */
type CardFilm = {
  readonly id: string
  readonly title: string
  readonly poster: string | null
}

/** Her Perfil's preview: her name, "No Finder desde" and her Favoritos. */
export function profilePreview(
  profile: PublicProfile,
  posters: Readonly<Record<string, string | null>>,
): SocialPreview<ProfileCardShows> {
  const since = PROFILE.memberSince(shortDate(profile.memberSince))
  const favorites: CardFilm[] = profile.favorites.map((f) => ({
    id: f.film,
    title: f.title,
    poster: posters[f.film] ?? null,
  }))
  const description =
    favorites.length === 0
      ? since
      : `${since} · ${COPY.favorites(favorites.map((f) => f.title))}`
  return {
    title: profile.name,
    description,
    card: {
      path: `/cartao/perfil/${encodeURIComponent(profile.handle)}.jpg`,
      shows: {
        revision: REVISION,
        name: profile.name,
        since,
        favorites,
        label: `${profile.name}: ${description}`,
      },
    },
  }
}

/** A public Lista's preview: its title, whose it is and its first
 * posters, in its order (numbered when it is ranked). */
export function listPreview(
  list: FilmListJson,
  name: string,
  posters: Readonly<Record<string, string | null>>,
): SocialPreview<ListCardShows> {
  const owner = COPY.listOf(name)
  const count = [
    COPY.films(list.items.length),
    ...(list.ranked ? [COPY.ranked] : []),
  ].join(', ')
  const description = cut(list.description?.trim() || `${owner} · ${count}`)
  return {
    title: list.title,
    description,
    card: {
      path: `/cartao/lista/${encodeURIComponent(list.owner)}/${encodeURIComponent(list.id)}.jpg`,
      shows: {
        revision: REVISION,
        title: list.title,
        owner,
        count,
        ranked: list.ranked,
        films: list.items.slice(0, LIST_POSTERS).map((item) => ({
          id: item.film,
          title: item.title,
          poster: posters[item.film] ?? null,
        })),
        label: `${list.title}: ${description}`,
      },
    },
  }
}

/** The engine's answer, or null when a visitor sees nothing there (and it
 * is logged when the engine failed for another reason). */
const visible = <T>(outcome: Outcome<T>): T | null => {
  if (outcome.exitCode === 0) return outcome.output
  if (outcome.output.error.code !== 'not_found') logEngineError(outcome)
  return null
}

/** The posters of `films`; none when TMDB fails. */
async function postersOf(
  films: readonly string[],
): Promise<Record<string, string | null>> {
  if (films.length === 0) return {}
  const covers = await appEngine().run(filmCovers({ films: [...films] }))
  return covers.exitCode === 0 ? covers.output : {}
}

/** Her Perfil's preview as a visitor reads it; null where a visitor sees
 * none (closed, Oculto, no Conta, unknown) or the engine failed. */
export async function appProfilePreview(
  handle: string,
): Promise<SocialPreview<ProfileCardShows> | null> {
  const profile = visible(
    await appEngine().run(publicProfile({ handle, viewer: null })),
  )
  if (profile === null) return null
  const posters = await postersOf(profile.favorites.map((f) => f.film))
  return profilePreview(profile, posters)
}

/** The preview of the Lista `id` under `handle`'s Perfil as a visitor
 * reads it; null where a visitor sees none (private, Oculto, a closed
 * Perfil, another handle's) or the engine failed. */
export async function appListPreview(
  handle: string,
  id: string,
): Promise<SocialPreview<ListCardShows> | null> {
  const engine = appEngine()
  const [profile, list] = await Promise.all([
    engine.run(publicProfile({ handle, viewer: null })).then(visible),
    engine.run(listGet({ id, viewer: null })).then(visible),
  ])
  if (
    profile === null ||
    list === null ||
    list.owner !== profile.handle ||
    list.visibility !== 'public'
  )
    return null
  const posters = await postersOf(
    list.items.slice(0, LIST_POSTERS).map((item) => item.film),
  )
  return listPreview(list, profile.name, posters)
}

/** A page's tags from its preview; none (the site's defaults stay) where
 * a visitor sees nothing. */
export const previewMeta = (
  origin: string,
  path: string,
  preview: SocialPreview<unknown> | null,
): readonly Meta[] =>
  preview === null ? [] : linkPreview({ origin, path, ...preview })

/** The default card, for what a visitor does not see. */
async function defaultCard(request: Request): Promise<Response> {
  const [{ cardResponse }, { DefaultLinkCard }, { DEFAULT_CARD, SITE }] =
    await Promise.all([
      import('./card-image'),
      import('#/ui/ds/default-link-card'),
      import('#/ui/link-preview'),
    ])
  return cardResponse(request, {
    card: DEFAULT_CARD,
    component: DefaultLinkCard,
    props: { name: SITE.name, tagline: DEFAULT_CARD.shows.tagline },
  })
}

/** The response of `/cartao/perfil/<handle>.jpg`: her Perfil's card, or
 * the default card where a visitor sees no Perfil. */
export async function profileCardResponse(
  request: Request,
  handle: string,
): Promise<Response> {
  const preview = await appProfilePreview(handle)
  if (preview === null) return defaultCard(request)
  const [{ cardResponse }, { ProfileLinkCard }] = await Promise.all([
    import('./card-image'),
    import('#/ui/ds/profile-link-card'),
  ])
  return cardResponse(request, {
    card: preview.card,
    component: ProfileLinkCard,
    props: preview.card.shows,
  })
}

/** The response of `/cartao/lista/<handle>/<id>.jpg`: the Lista's card, or
 * the default card where a visitor sees no such Lista. */
export async function listCardResponse(
  request: Request,
  handle: string,
  id: string,
): Promise<Response> {
  const preview = await appListPreview(handle, id)
  if (preview === null) return defaultCard(request)
  const [{ cardResponse }, { ListLinkCard }] = await Promise.all([
    import('./card-image'),
    import('#/ui/ds/list-link-card'),
  ])
  return cardResponse(request, {
    card: preview.card,
    component: ListLinkCard,
    props: preview.card.shows,
  })
}
