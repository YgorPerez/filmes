import { createServerFn } from '@tanstack/react-start'
import { csvPreviewRequest, type CsvPreviewer } from './import-action'
import { ownerMiddleware, pathSlug, requireOwner } from './owner'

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

/** Meu gosto's part of the setup guide: the steps she skipped and the
 * connector's address (`startData`). */
export const readMyStart = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .handler(async ({ context }) => {
    requireOwner(context.owner)
    const { appMyStart } = await import('#/platform/setup-guide')
    return appMyStart(context.owner)
  })

/** Her shows in progress and finished, for Continuar assistindo
 * (`showsOf`, #520); null when the engine cannot say. */
export const readShows = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(pathSlug)
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appShows } = await import('#/platform/show-progress')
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

/** Her Nota in force of one film and where it came from (#923): the
 * Diário's form shows it and starts from it. Null without one. */
export const readMyRating = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((value: unknown) => {
    const film = (value ?? {}) as Record<string, unknown>
    if (typeof film.id !== 'string' || !/^tt\d+$/.test(film.id))
      throw new Error('film id required')
    return { id: film.id }
  })
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appRatingOf } = await import('#/platform/imports')
    return appRatingOf(data.id, context.owner)
  })

/** Meu gosto's look at her taste (#274): the genres and directors of the
 * films she liked. Null when the engine cannot run. */
export const readTasteSummary = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .handler(async ({ context }) => {
    requireOwner(context.owner)
    const { appTasteSummary } = await import('#/platform/imports')
    return appTasteSummary(context.owner)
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

// Meu gosto's "Programas" (#635, #1154): the Programas she sees, read on
// the server.
// Apart from `list-filter-params.ts`, which the pages import too.

/** Her Programas (`appMyPrograms`); null when the engine cannot run
 * here. */
export const readMyPrograms = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .handler(async ({ context }) => {
    requireOwner(context.owner)
    const { appMyPrograms } = await import('#/platform/notes')
    return appMyPrograms(context.owner.person)
  })
