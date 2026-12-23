import { createServerFn } from '@tanstack/react-start'
import { csvPreviewRequest, type CsvPreviewer } from './gallery-search'
import { ownerMiddleware, pathSlug, requireOwner } from './owner'
import { requestContext } from '#/platform/form-post'
import type {
  ChoiceSettingsJson,
  LinkWeightPreview,
  SeedGridFilters,
  PlaybackProfileJson,
} from '@filmes/engine'
import { CHOICE_LINKS, type ChoiceLink } from './person-action'
import { oneOf } from './form-fields'
import type { FavoriteAsk } from '@filmes/finder/favorites'
import type { SeedAnswer, SeedExpansionAnswer } from '#/platform/people'

/** What a Pessoa's import page shows (`importsPage`). A request with no
 * Dono is refused: the page gate does not protect a server function. */
export const readImportsPage = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(pathSlug)
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appImportsPage } = await import('#/platform/imports')
    return appImportsPage(data, context.owner.person)
  })

/** What the resolution queue shows (`queuePage`). */
export const readQueue = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .handler(async ({ context }) => {
    requireOwner(context.owner)
    const { appQueuePage } = await import('#/platform/imports')
    return appQueuePage()
  })

/** A mapped CSV's preview (#645): its first rows resolved, nothing
 * written. A POST, for the file's text. */
const previewCsvFile = createServerFn({ method: 'POST' })
  .middleware([ownerMiddleware])
  .validator(csvPreviewRequest)
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appCsvPreview } = await import('#/platform/imports')
    return appCsvPreview(data)
  })

/** The mapper's previewer: the server function, by its data. */
export const previewCsv: CsvPreviewer = (request) =>
  previewCsvFile({ data: request })

/** What `/pessoas` lists (`peopleList`). A request with no Dono is refused:
 * the page gate does not protect a server function. */
export const readPeopleList = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .handler(async ({ context }) => {
    requireOwner(context.owner)
    const { appPeopleList } = await import('#/platform/people')
    return appPeopleList(context.owner)
  })

/** What `/pessoas/<slug>` shows (`personPage`). */
export const readPersonPage = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(pathSlug)
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appPersonPage } = await import('#/platform/people')
    return appPersonPage(data, context.owner)
  })

/** A page of what a Pessoa may pick as a Favorito (#3197). A request with no
 * Dono is refused, and the engine refuses a Pessoa she cannot see. */
export const readFavoriteTitles = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((value: unknown) => {
    const { person, query, after } = (value ?? {}) as Record<string, unknown>
    return { person: pathSlug(person), query, after } as {
      person: string
    } & FavoriteAsk
  })
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appFavoriteTitles } = await import('#/platform/favorites')
    return appFavoriteTitles(data, context.owner.person)
  })

/** Meu gosto's part of the setup guide: the steps she skipped and the
 * connector's address (`startData`). */
export const readMyStart = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .handler(async ({ context }) => {
    requireOwner(context.owner)
    const { appMyStart } = await import('#/platform/sessions')
    return appMyStart(context.owner)
  })

/** Her shows in progress and finished, for Continuar assistindo
 * (`showsOf`, #520); null when the engine cannot say. */
export const readShows = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(pathSlug)
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appShows } = await import('#/platform/film-page')
    return appShows(data)
  })

/** What the rating screen (`RATINGS_PATH`) shows: the logged-in Dono's Fila de Notas
 * (`ratingQueuePage`). A request with no Dono is refused: the page gate
 * does not protect a server function. */
export const readRatingQueue = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .handler(async ({ context }) => {
    requireOwner(context.owner)
    const { appRatingQueue } = await import('#/platform/imports')
    return appRatingQueue(context.owner)
  })

/** One film's card for the rating screen (#274): the poster, the synopsis,
 * the directors and the runtime, asked as the card comes up, so the page
 * opens without waiting for TMDB. Null when there is none. */
export const readFilmCard = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((value: unknown) => {
    const film = (value ?? {}) as Record<string, unknown>
    if (typeof film.id !== 'string' || !/^tt\d+$/.test(film.id))
      throw new Error('film id required')
    return { id: film.id }
  })
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appFilmCard } = await import('#/platform/imports')
    return appFilmCard(data.id, context.owner)
  })

/** Her Nota of each of some films (#274), so the rating screen says "sua
 * nota 9" on the film on the card and on the search's results. */
export const readMyRatings = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((value: unknown) => {
    const films = (value ?? {}) as Record<string, unknown>
    if (
      !Array.isArray(films.ids) ||
      films.ids.length > 100 ||
      !films.ids.every((id) => typeof id === 'string' && /^tt\d+$/.test(id))
    )
      throw new Error('film ids required')
    return { ids: films.ids as string[] }
  })
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appRatingsOf } = await import('#/platform/imports')
    return appRatingsOf(data.ids, context.owner)
  })

// Meu gosto's "Programas" (#635, #1154): the Programas she sees, read on the server. Apart from
// `list-filter-params.ts`, which the pages import too.

/** Her Programas (`appMyPrograms`); null when the engine cannot run
 * here. */
export const readMyPrograms = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .handler(async ({ context }) => {
    requireOwner(context.owner)
    const { appMyPrograms } = await import('#/platform/operations')
    return appMyPrograms(context.owner.person)
  })

/** What goes, for the page (`accountDeletion`); null when this server
 * cannot delete a Conta. */
export const readAccountDeletion = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .handler(async ({ context }) => {
    requireOwner(context.owner)
    const { appAccountDeletion } = await import('#/platform/push')
    return appAccountDeletion(context.owner)
  })

/** The same, for a Conta that has not given the sign-up step (#2534):
 * deleting her data is her right without accepting the Termos (LGPD art.
 * 18). `undefined` when there is no Conta logged in. */
export const readConsentAccountDeletion = createServerFn({
  method: 'GET',
}).handler(async () => {
  const { consentAccountDeletion } = await import('#/platform/push')
  return { deletion: await consentAccountDeletion(requestContext().http) }
})

export const deleteAccount = createServerFn({ method: 'POST' })
  .validator((data: { confirm: string }) => {
    if (typeof data?.confirm !== 'string')
      throw new Error('Missing confirmation')
    return { confirm: data.confirm }
  })
  .handler(async ({ data }) => {
    const { serveAccountDeletion } = await import('#/platform/push')
    return serveAccountDeletion(requestContext().http, data.confirm)
  })

/** Como o app escolhe (#1000): her settings, or those of a Pessoa she
 * sees (#1300), for the screen. Apart from `person-action.ts`, which the
 * server's action reads. */
export const readChoiceSettings = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((person: unknown) =>
    typeof person === 'string' && person !== '' ? person : undefined,
  )
  .handler(async ({ context, data }): Promise<ChoiceSettingsJson | null> => {
    requireOwner(context.owner)
    const { appChoiceSettings } = await import('#/platform/people')
    return appChoiceSettings(context.owner, data)
  })

/** The full Finder TV audio and subtitle preferences for her or someone she keeps. */
export const readAudioProfile = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((person: unknown) =>
    typeof person === 'string' && person !== '' ? person : undefined,
  )
  .handler(async ({ context, data }): Promise<PlaybackProfileJson | null> => {
    requireOwner(context.owner)
    const { appAudioProfile } = await import('#/platform/people')
    return appAudioProfile(context.owner, data)
  })

/** What the preview of an elo weight asks: whose, which elo, which
 * weight. */
type LinkWeightAsk = { person: string; link: ChoiceLink; weight: number }

const ask = (value: unknown): LinkWeightAsk => {
  const { person, link, weight } = (value ?? {}) as Record<string, unknown>
  const l = oneOf(CHOICE_LINKS, typeof link === 'string' ? link : undefined)
  if (
    typeof person !== 'string' ||
    person === '' ||
    !l ||
    typeof weight !== 'number' ||
    !Number.isFinite(weight)
  )
    throw new Error('person, link and weight required')
  return { person, link: l, weight }
}

/** Her solo top 10 now and with the elo at the new weight, before it is
 * saved (#544, #1300); null when the engine cannot answer. Writes
 * nothing. */
export const readLinkWeightPreview = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(ask)
  .handler(async ({ context, data }): Promise<LinkWeightPreview | null> => {
    requireOwner(context.owner)
    const { appLinkWeightPreview } = await import('#/platform/people')
    return appLinkWeightPreview(context.owner, data)
  })

// The Grade de sementes of Nova Sessão (#499, map #455): server functions over the engine's `seedGrid` and
// `expandSeed`, which the grid calls as the Dono changes the Presentes and picks tiles, and the tiles' covers, asked
// apart a few at a time (#1507).

const IMDB_ID = /^tt\d+$/
const SLUG = /^[\p{L}\p{N}_-]+$/u

/** A list of strings that match `pattern`, at most `max`; else a throw. */
function listOf(value: unknown, pattern: RegExp, max: number): string[] {
  if (
    !Array.isArray(value) ||
    value.length > max ||
    !value.every((item) => typeof item === 'string' && pattern.test(item))
  )
    throw new Error('bad list')
  return value as string[]
}

/** The grid's kind (#531): `show` for Séries de TV; films when absent. */
function kindOf(value: unknown): { kind?: 'show' } {
  if (value === undefined || value === 'film') return {}
  if (value === 'show') return { kind: 'show' }
  throw new Error('bad kind')
}

const record = (value: unknown): Record<string, unknown> => {
  if (typeof value !== 'object' || value === null) throw new Error('no data')
  return value as Record<string, unknown>
}

const GENRE = /^[A-Za-z][A-Za-z -]{0,39}$/

/** The grid's filters (#1582): seen or unseen by the Presentes, IMDb
 * genres and decades; each left out when absent. */
function filtersOf(value: unknown): { filters?: SeedGridFilters } {
  if (value === undefined) return {}
  const data = record(value)
  const seen =
    data.seen === 'seen' || data.seen === 'unseen' ? data.seen : undefined
  if (data.seen !== undefined && seen === undefined) throw new Error('bad seen')
  const genres = listOf(data.genres ?? [], GENRE, 30)
  const decades: unknown = data.decades ?? []
  if (
    !Array.isArray(decades) ||
    decades.length > 20 ||
    !decades.every(
      (d: unknown) =>
        typeof d === 'number' &&
        Number.isInteger(d) &&
        d >= 1870 &&
        d <= 2090 &&
        d % 10 === 0,
    )
  )
    throw new Error('bad decades')
  const filters: SeedGridFilters = {
    ...(seen !== undefined && { seen }),
    ...(genres.length > 0 && { genres }),
    ...(decades.length > 0 && { decades: decades as number[] }),
  }
  return Object.keys(filters).length === 0 ? {} : { filters }
}

/** `seedGrid`'s input: the Presentes' slugs, the picked tiles, the kind
 * and the filters. */
function seedGridParams(value: unknown) {
  const data = record(value)
  return {
    attendees: listOf(data.attendees, SLUG, 20),
    picked: listOf(data.picked ?? [], IMDB_ID, 5),
    ...kindOf(data.kind),
    ...filtersOf(data.filters),
  }
}

/** `expandSeed`'s input: the Presentes, the picked tile, the grid and its
 * kind. */
function seedExpansionParams(value: unknown) {
  const data = record(value)
  const [filmId] = listOf([data.filmId], IMDB_ID, 1)
  return {
    attendees: listOf(data.attendees, SLUG, 20),
    filmId: filmId as string,
    shown: listOf(data.shown, IMDB_ID, 200),
    ...kindOf(data.kind),
  }
}

/** The covers' input: the films' IMDb ids, at most a grid's 24. */
function seedCoversParams(value: unknown) {
  return { films: listOf(record(value).films, IMDB_ID, 24) }
}

const readSeedGrid = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(seedGridParams)
  .handler(async ({ context, data }): Promise<SeedAnswer> => {
    requireOwner(context.owner)
    const { appSeedTiles } = await import('#/platform/people')
    return appSeedTiles(data)
  })

const readSeedExpansion = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(seedExpansionParams)
  .handler(async ({ context, data }): Promise<SeedExpansionAnswer> => {
    requireOwner(context.owner)
    const { appSeedExpansion } = await import('#/platform/people')
    return appSeedExpansion(data)
  })

const readSeedCovers = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(seedCoversParams)
  .handler(
    async ({ context, data }): Promise<Record<string, string | null>> => {
      requireOwner(context.owner)
      const { appSeedCovers } = await import('#/platform/people')
      return appSeedCovers(data.films)
    },
  )

export type SeedLoaders = {
  grid: (request: ReturnType<typeof seedGridParams>) => Promise<SeedAnswer>
  /** The films' covers, null for a film with none. */
  covers: (
    request: ReturnType<typeof seedCoversParams>,
  ) => Promise<Record<string, string | null>>
  expand: (
    request: ReturnType<typeof seedExpansionParams>,
  ) => Promise<SeedExpansionAnswer>
}

/** The grid's calls to the server. */
export const seedLoaders: SeedLoaders = {
  grid: (data) => readSeedGrid({ data }),
  covers: (data) => readSeedCovers({ data }),
  expand: (data) => readSeedExpansion({ data }),
}
