import type { RateModeCommand } from '#/content/taste-inputs'
import {
  type Result,
  authorize,
  identity,
  isResult,
  destination,
  failureOf,
} from './form-post'
// The Galeria's rating mode (#569, map #452): whose taste the logged-in
// Dono rates (herself, or a Pessoa who is no Dono: a guest, a kid; another
// Dono rates for herself), the films that Pessoa has not seen, and Pronto,
// which writes the Notas and the films seen without one to her file in one
// commit (`personRate`). Server only.

import {
  personRate,
  ratingProgress,
  type Engine,
  type Outcome,
  type RatingProgress,
} from '@filmes/engine'
import {
  RATING_MODE_PATH,
  parseRatingMode,
  ratingModeHref,
  ratingModeSearch,
  unseenSearch,
  type RatingModeRefusal,
  type RatingModeSearch,
} from '#/content/gallery-search'
import { appEngine, logEngineError } from './engine'
import { galleryPage, type GalleryPage } from './gallery'

/** The logged-in Dono who rates: her Pessoa, and her name and e-mail for
 * the commit. */
export type Viewer = {
  readonly person: string
  readonly name: string
  readonly email: string
}

export type RatingModeView =
  | {
      readonly kind: 'page'
      readonly person: string
      readonly name: string
      /** She rates for herself. */
      readonly self: boolean
      readonly rated: number
      readonly needed: number
      /** She has an import (#1538). */
      readonly imported: boolean
      /** She is no Dono and has no birth year: the page asks it, so the
       * grid can start at her age (#1222). */
      readonly askAge?: boolean
      /** The page of the Galeria asked for; null when the engine cannot
       * run here. */
      readonly gallery: GalleryPage | null
    }
  | { readonly kind: 'refused'; readonly reason: 'dono' | 'pessoa' }
  | { readonly kind: 'unavailable' }

type Whose =
  | { readonly kind: 'ok'; readonly progress: RatingProgress }
  | { readonly kind: 'refused'; readonly reason: RatingModeRefusal }

/** Whose taste `pessoa` names, if the Dono `viewer` may rate for her. */
export async function whoseRating(
  engine: Engine,
  viewer: Viewer,
  pessoa: string | undefined,
): Promise<Whose> {
  const outcome: Outcome<RatingProgress> = await engine.run(
    ratingProgress({ person: pessoa ?? viewer.person }),
    { owner: viewer.person },
  )
  if (outcome.exitCode !== 0) {
    if (outcome.output.error.code === 'unknown_person')
      return { kind: 'refused', reason: 'pessoa' }
    logEngineError(outcome)
    return { kind: 'refused', reason: failureOf(outcome) }
  }
  const progress = outcome.output
  return progress.owner && progress.person !== viewer.person
    ? { kind: 'refused', reason: 'dono' }
    : { kind: 'ok', progress }
}

/** The rating mode `search` asks for, as the Dono `viewer` sees it, with
 * the page of the Galeria after `cursor` (the first without one, #894). */
export async function ratingModePage(
  engine: Engine,
  viewer: Viewer,
  search: RatingModeSearch,
  cursor?: string,
): Promise<RatingModeView> {
  const found = await whoseRating(engine, viewer, search.pessoa)
  if (found.kind === 'refused')
    return found.reason === 'dono' || found.reason === 'pessoa'
      ? { kind: 'refused', reason: found.reason }
      : { kind: 'unavailable' }
  const { progress } = found
  return {
    kind: 'page',
    person: progress.person,
    name: progress.name,
    self: progress.person === viewer.person,
    rated: progress.rated,
    needed: progress.needed,
    imported: progress.imported,
    askAge: !progress.owner && progress.birthYear === null,
    gallery: await galleryPage(engine, viewer.person, unseenSearch(search), {
      subject: progress.person,
      cursor,
    }),
  }
}

/** What Pronto saved, as the bar counted it before (#1420): the Notas
 * (a film given one and "Vi, sem nota" too keeps the Nota), and apart the
 * films seen without one. */
const writtenAnswer = (draft: {
  ratings: readonly { film: string }[]
  seen: readonly string[]
}): Pick<RatingModeSearch, 'feito' | 'vistos'> => {
  const rated = new Set(draft.ratings.map(({ film }) => film))
  const seen = new Set(draft.seen.filter((film) => !rated.has(film))).size
  return { feito: rated.size, ...(seen > 0 && { vistos: seen }) }
}

/** `POST /galeria/avaliar/enviar?<the page's query>`: writes the draft to
 * the Pessoa of `pessoa`, signed by the logged-in Dono, and goes back to
 * the page saying how many (`feito`, `vistos`) or why not (`erro`). */
export async function rateModeAction(
  request: RateModeCommand,
  owner: Viewer | null,
  engine: Engine,
  origin: string | undefined,
): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const search = ratingModeSearch(Object.fromEntries(request.search))
  const back = (answer: Pick<RatingModeSearch, 'feito' | 'vistos' | 'erro'>) =>
    destination(ratingModeHref({ ...search, ...answer }, RATING_MODE_PATH))
  const draft = parseRatingMode(request.data)
  if (draft === null) return back({ erro: 'pedido' })
  const found = await whoseRating(engine, poster, search.pessoa)
  if (found.kind === 'refused') return back({ erro: found.reason })
  const outcome = await engine.run(
    personRate({
      person: found.progress.person,
      ...draft,
      author: { name: poster.name, email: poster.email },
    }),
    { owner: poster.person },
  )
  if (outcome.exitCode === 0) return back(writtenAnswer(draft))
  if (outcome.output.error.code === 'unknown_target')
    return back({ erro: 'alvo' })
  logEngineError(outcome)
  return back({ erro: failureOf(outcome) })
}

/** The rating mode for the app, as the logged-in Dono sees it. */
export const appRatingMode = (
  viewer: Viewer,
  search: RatingModeSearch,
  cursor?: string,
) => ratingModePage(appEngine(), viewer, search, cursor)

/** Pronto for the app, as the logged-in Dono. */
export const serveRateMode = async (request: RateModeCommand) => {
  const { owner, origin } = await identity(request.http)
  return rateModeAction(request, owner, appEngine(), origin)
}
