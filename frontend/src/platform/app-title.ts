import {
  filmPage,
  personRate,
  personSeenOf,
  ratePart,
  showParts,
  tvTitles,
  type Engine,
  type Outcome,
} from '@filmes/engine'
import { SHOW_STATE_ACTIONS } from '@filmes/finder/show-state'
import type { TitleActionDone } from '@filmes/finder/title-page'
import {
  PART_ACTIONS,
  parseFilmAction,
  parseShowAction,
  UNSEE_UNDO_MS,
  type FilmAction,
} from '#/content/person-action'
import { FILM_ACTIONS } from '#/ui/film-declared'
import { episodeKey, changeEpisodes } from './episode-marks'
import { missing, reply, unavailable } from './app-reply'
import { noticeOf, runFilmAction } from './film-action'
import { fullCrewView } from './full-crew'
import { strings } from './is-object'
import { ownerAuthor, peopleFromEngine, type Acting } from './people'
import { titlesElsewhere } from './other-titles'
import { videosBesides } from './other-videos'
import { outsideReviewViews } from './outside-reviews'
import { similarCards, similarThemeCards } from './similar-titles'
import { newsOf } from './title-news'
import {
  foreignReleases,
  personalShowProgress,
  titlePage,
  type Allowed,
  type Log,
} from './title-page'
import { makeUnseenSends } from './unsee'

// The title page on the phone and the TV (#2153): `titulo` reads the view
// model the web's `/filme` reads, for one profile of the paired Casa, and
// `acao` runs Dar nota, Quero ver, Tirar da lista, Nunca mais and Tirar o Veto as
// she would on the web, Vi sem nota (#2841) as Dar notas does, and Não vi with its Desfazer (#2853) as the web's page
// does, answering with the page again. Only a member of the Casa, unlocked; a child sees no title above her age's Classificação,
// in the page or among its related films. Server only.

/** A request of the app for one profile and one title. */
type Asked = {
  readonly attendees?: readonly string[]
  readonly person: string
  readonly film: string
}

const FILM = /^tt\d+$/

/** The profile and the title of `body`, or null when it holds neither. */
export function askedOf(body: Record<string, unknown>): Asked | null {
  const { person, film, attendees } = body
  if (
    typeof person !== 'string' ||
    typeof film !== 'string' ||
    !FILM.test(film)
  )
    return null
  if (
    attendees !== undefined &&
    (!strings(attendees) || !attendees.includes(person))
  )
    return null
  return { person, film, attendees }
}

/** What `read` gives of the title through the TV's grant, or why the grant
 * failed. */
async function granted<T>(
  engine: Engine,
  token: string,
  person: string | readonly string[],
  read: (allowed: Allowed) => Promise<T>,
): Promise<T | Outcome<never>> {
  let refused: Outcome<never> | null = null
  const page = await read(async (ids) => {
    const kept = await engine.run(tvTitles(token, person, ids))
    if (kept.exitCode === 0) return kept.output
    refused ??= kept
    return []
  })
  return refused ?? page
}

/** Her page of the title. */
const pageFor = (
  engine: Engine,
  token: string,
  { person, film, attendees }: Asked,
  log: Log,
) =>
  granted(engine, token, attendees ?? person, (allowed) =>
    titlePage(engine, film, person, { log, allowed, attendees }),
  )

/** What `granted` read as the app hears it; `refused` says why the grant
 * failed, as the other TV reads do. */
function pageReply<T extends object>(
  page: T | 'unknown' | null | Outcome<never>,
  refused: (outcome: Outcome<never>) => Response,
  done?: (page: T) => unknown,
) {
  if (page === null) return unavailable()
  if (page === 'unknown') return missing()
  if ('exitCode' in page) return refused(page)
  return reply(done ? done(page) : page)
}

/** `titulo` with `part: 'similar'` (#2978): the titles most like it, which
 * the app asks for apart. Under `titulo`, an action every APK out there may
 * send. */
async function appSimilarTitles(
  engine: Engine,
  token: string,
  { person, film }: Asked,
  log: Log,
  refused: (outcome: Outcome<never>) => Response,
) {
  const cards = await granted(engine, token, person, (allowed) =>
    similarCards(engine, film, person, { log, allowed }),
  )
  return pageReply(cards, refused, (titles) => ({ titles }))
}

/** `titulo` with `part: 'outside'` (#3833): the reviews from Trakt, which
 * the app asks for when the section opens. */
async function appOutsideReviews(
  engine: Engine,
  token: string,
  { person, film }: Asked,
  log: Log,
  refused: (outcome: Outcome<never>) => Response,
) {
  const found = await granted(engine, token, person, (allowed) =>
    outsideReviewViews(engine, film, person, { log, allowed }),
  )
  return pageReply(found, refused, (reviews) => ({ reviews }))
}

/** `titulo` with `part: 'news'` (#3850): the Notícias of a film, which the
 * phone asks for once the section opens. */
async function appNews(
  engine: Engine,
  token: string,
  { person, film }: Asked,
  log: Log,
  refused: (outcome: Outcome<never>) => Response,
) {
  const found = await granted(engine, token, person, (allowed) =>
    newsOf(engine, film, person, { log, allowed }),
  )
  return pageReply(found, refused, (news) => ({ news }))
}

/** `titulo` with `part: 'crew'` (#3814): everyone who worked on the title,
 * which the app asks for when she opens the list. */
async function appTitleCrew(
  engine: Engine,
  token: string,
  { person, film }: Asked,
  log: Log,
  refused: (outcome: Outcome<never>) => Response,
) {
  const found = await granted(engine, token, person, async (allowed) =>
    (await allowed([film])).includes(film)
      ? fullCrewView(engine, film, log)
      : 'unknown',
  )
  return pageReply(found, refused, (crew) => ({ crew }))
}

/** `titulo` with `part: 'themes'` (#3842): the same titles in rows by theme. */
async function appSimilarThemes(
  engine: Engine,
  token: string,
  { person, film }: Asked,
  log: Log,
  refused: (outcome: Outcome<never>) => Response,
) {
  const rows = await granted(engine, token, person, (allowed) =>
    similarThemeCards(engine, film, person, { log, allowed }),
  )
  return pageReply(rows, refused, (themes) => ({ themes }))
}

/** `titulo` with `part: 'videos'` (#3838): its videos besides the trailer,
 * which the app asks for when she opens the section. */
async function appOtherVideos(
  engine: Engine,
  token: string,
  { person, film }: Asked,
  log: Log,
  refused: (outcome: Outcome<never>) => Response,
) {
  const found = await granted(engine, token, person, async (allowed) =>
    (await allowed([film])).includes(film)
      ? videosBesides(engine, film, log)
      : 'unknown',
  )
  return pageReply(found, refused, (videos) => ({ videos }))
}

/** `titulo` with `part: 'releases'` (#3812): when the film opens out of
 * Brazil, which the app asks for when she opens the section. */
async function appForeignReleases(
  engine: Engine,
  token: string,
  { person, film }: Asked,
  log: Log,
  refused: (outcome: Outcome<never>) => Response,
) {
  const found = await granted(engine, token, person, async (allowed) =>
    (await allowed([film])).includes(film)
      ? foreignReleases(engine, film, log)
      : 'unknown',
  )
  return pageReply(found, refused, (releases) => ({ releases }))
}

/** `titulo` with `part: 'titles'` (#3815): its names in other countries,
 * which the app asks for when she opens the section. */
async function appOtherTitles(
  engine: Engine,
  token: string,
  { person, film }: Asked,
  log: Log,
  refused: (outcome: Outcome<never>) => Response,
) {
  const found = await granted(engine, token, person, async (allowed) =>
    (await allowed([film])).includes(film)
      ? titlesElsewhere(engine, film, log)
      : 'unknown',
  )
  return pageReply(found, refused, (titles) => ({ titles }))
}

/** `titulo` with `part: 'parts'` (#4228): the parts of a show with her Notas of them, which the app asks for once its
 * page is there: the anime map may ask TMDB. */
async function appTitleParts(
  engine: Engine,
  token: string,
  { person, film }: Asked,
  log: Log,
  refused: (outcome: Outcome<never>) => Response,
) {
  const found = await granted(engine, token, person, async (allowed) => {
    if (!(await allowed([film])).includes(film)) return 'unknown'
    const read = await engine.run(showParts({ show: film, person }), {
      owner: person,
    })
    if (read.exitCode === 0) return read.output.parts
    log(read)
    return null
  })
  return pageReply(found, refused, (parts) => ({ parts }))
}

/** `titulo`: the title page as the profile sees it. */
async function appTitle(
  engine: Engine,
  token: string,
  asked: Asked,
  log: Log,
  refused: (outcome: Outcome<never>) => Response,
) {
  return pageReply(await pageFor(engine, token, asked, log), refused)
}

/** What reads a `titulo`, by the part of the page it asks for. */
export function titleRead(part: unknown) {
  switch (part) {
    case 'parts':
      return appTitleParts
    case 'similar':
      return appSimilarTitles
    case 'themes':
      return appSimilarThemes
    case 'crew':
      return appTitleCrew
    case 'releases':
      return appForeignReleases
    case 'titles':
      return appOtherTitles
    case 'videos':
      return appOtherVideos
    case 'outside':
      return appOutsideReviews
    case 'news':
      return appNews
    default:
      return appTitle
  }
}

/** Vi sem nota, from a card's menu and Dar notas (#2841). */
const SEEN_ACTION = 'vi-sem-nota'

/** Não vi and its Desfazer (#2853), by the names the web's form posts. */
const UNSEE_ACTIONS: ReadonlySet<unknown> = new Set([
  'nao-vi',
  'desfazer-nao-vi',
])

/** The actions of the page the app offers. */
const APP_ACTIONS = new Set([
  'nota',
  'quero-ver',
  'tirar-da-lista',
  'vetar',
  'remover-veto',
  'pular-fillers',
  'incluir-fillers',
  ...Object.keys(SHOW_STATE_ACTIONS),
])

type AppAction = Extract<
  FilmAction,
  {
    kind:
      | 'rate'
      | 'want'
      | 'unwant'
      | 'veto'
      | 'unveto'
      | 'showState'
      | 'skipFiller'
      | 'includeFiller'
  }
>

/** The action the app asked, or null for any the page does not offer. */
function appActionOf(body: Record<string, unknown>): AppAction | null {
  const { acao, texto, id } = body
  if (typeof acao !== 'string' || !APP_ACTIONS.has(acao)) return null
  const action = parseFilmAction({
    action: acao,
    rating: typeof body.rating === 'number' ? String(body.rating) : undefined,
    text: typeof texto === 'string' ? texto.slice(0, 500) : undefined,
    id: typeof id === 'string' ? id : undefined,
  })
  return action as AppAction | null
}

/** `acao`: runs the action as the profile, then reads her page again. */
export async function appTitleAction(
  engine: Engine,
  token: string,
  asked: Asked,
  body: Record<string, unknown>,
  log: Log,
  refused: (outcome: Outcome<never>) => Response,
) {
  const action = appActionOf(body)
  const episodes = body.acao === 'progresso' || body.acao === 'marcar'
  const seen = body.acao === SEEN_ACTION
  const unsee = UNSEE_ACTIONS.has(body.acao)
  const part = partRatingOf(asked, body)
  if (!action && !episodes && !seen && !unsee && !part)
    return reply({ error: 'invalid_request' }, 400)
  // Her grant first: the action runs only for a profile the TV may show
  // this title to.
  const kept = await engine.run(tvTitles(token, asked.person, [asked.film]))
  if (kept.exitCode !== 0) return refused(kept)
  if (!kept.output.includes(asked.film)) return missing()
  // The profile acts in her own file and signs the commit with her slug and no e-mail, as the engine's `authorOf` does
  // for a Pessoa without one: the TV has no Conta.
  const profile: Acting = {
    person: asked.person,
    name: asked.person,
    email: '',
  }
  if (seen) return seenAction(engine, token, profile, asked, log, refused)
  if (unsee)
    return unseeAction(engine, token, profile, asked, body, log, refused)
  if (part) return partRating(engine, token, profile, part, log, refused)
  if (!action) return episodeAction(engine, token, profile, asked.film, body)
  if (action.kind === 'rate') {
    // Resolve the editable fact from this profile and title, never from a device-supplied id.
    const current = await engine.run(
      filmPage({ id: asked.film, viewer: asked.person }),
      { owner: asked.person },
    )
    if (current.exitCode !== 0) return refused(current)
    action.replaces = current.output.viewer?.rating?.id
  }
  const done = await runFilmAction(
    peopleFromEngine(engine),
    profile,
    action,
    asked.film,
  )
  if (done.exitCode !== 0) {
    if (!done.output.error.code.startsWith('unknown_')) log(done)
    return reply({ error: 'refused', message: FILM_ACTIONS.refusals.item }, 409)
  }
  const notice =
    FILM_ACTIONS.notices[done.output === 'igual' ? 'igual' : noticeOf(action)]
  return pageReply(
    await pageFor(engine, token, asked, log),
    refused,
    (page): TitleActionDone => ({ notice, page }),
  )
}

/** Her Nota of a part (#4228), as the site's form says it: `rating` null takes it out. */
function partRatingOf(
  { person, film }: Asked,
  { acao, episodes, rating }: Record<string, unknown>,
) {
  if (acao !== PART_ACTIONS.rate || !Array.isArray(episodes)) return null
  if (rating !== null && typeof rating !== 'number') return null
  const action = parseShowAction({
    person,
    show: film,
    action: acao,
    episodes: episodes.map(String),
    rating: rating === null ? undefined : String(rating),
  })
  return action?.kind === 'ratePart' ? action : null
}

async function partRating(
  engine: Engine,
  token: string,
  by: Acting,
  { show, episodes, rating }: NonNullable<ReturnType<typeof partRatingOf>>,
  log: Log,
  refused: (outcome: Outcome<never>) => Response,
) {
  const { person } = by
  const done = await engine.run(
    ratePart({
      person,
      show,
      episodes,
      rating,
      source: 'página da série',
      author: ownerAuthor(by),
    }),
    { owner: person },
  )
  if (done.exitCode === 0)
    return appTitleParts(engine, token, { person, film: show }, log, refused)
  log(done)
  return reply({ error: 'refused' }, 409)
}

/** Vi sem nota: Dar notas' own write (`personRate`), a Já visto with no
 * Nota and no day she watched it. A title she has seen already, with a
 * Nota or not, stays as it is, so a second press adds nothing: null. */
export async function writeSeen(engine: Engine, by: Acting, film: string) {
  const { person } = by
  const owner = { owner: person }
  const marks = await engine.run(personSeenOf({ person, films: [film] }), owner)
  if (marks.exitCode !== 0) return marks
  if (marks.output[film] !== undefined) return null
  const input = { person, ratings: [], seen: [film], author: ownerAuthor(by) }
  return engine.run(personRate(input), owner)
}

async function seenAction(
  engine: Engine,
  token: string,
  profile: Acting,
  asked: Asked,
  log: Log,
  refused: (outcome: Outcome<never>) => Response,
) {
  const done = await writeSeen(engine, profile, asked.film)
  if (done && done.exitCode !== 0) {
    log(done)
    return reply({ error: 'refused' }, 409)
  }
  const notice = done ? 'Salvo como visto.' : FILM_ACTIONS.notices.igual
  return pageReply(
    await pageFor(engine, token, asked, log),
    refused,
    (page): TitleActionDone => ({ notice, page }),
  )
}

/** Não vi, or its Desfazer: the web page's own write (`unsee.ts`). Não vi
 * says how long the Desfazer lasts. One that cannot be done answers with
 * why and the page as it is: the app hears no words from an error. */
async function unseeAction(
  engine: Engine,
  token: string,
  profile: Acting,
  asked: Asked,
  { acao }: Record<string, unknown>,
  log: Log,
  refused: (outcome: Outcome<never>) => Response,
) {
  const unseen = makeUnseenSends(engine)
  const undoing = acao === 'desfazer-nao-vi'
  const done = await (undoing
    ? unseen.restore(profile, asked.film)
    : unseen.unsee(profile, asked.film))
  const { notices, refusals } = FILM_ACTIONS
  let notice = undoing ? notices.desfeito : notices['nao-vi']
  if (done === 'expired') notice = refusals.expirou
  else if (done !== 'restored' && done.exitCode !== 0) {
    const { error } = done.output
    if (error.reason === 'seen_elsewhere') notice = refusals['visto-fora']
    // Already not seen: the answer to the first press was lost.
    else if (error.code !== 'unknown_seen') {
      log(done)
      return reply({ error: 'refused', message: refusals.falha }, 409)
    }
  }
  return pageReply(
    await pageFor(engine, token, asked, log),
    refused,
    (page): TitleActionDone => ({
      notice,
      page,
      ...(notice === notices['nao-vi'] && { undoMs: UNSEE_UNDO_MS }),
    }),
  )
}

async function episodeAction(
  engine: Engine,
  token: string,
  profile: Acting,
  film: string,
  body: Record<string, unknown>,
) {
  if (body.acao === 'progresso') {
    const page = await personalShowProgress(engine, film, profile)
    return page ? reply(page) : missing()
  }
  const key = episodeKey()
  if (!key) return unavailable()
  return changeEpisodes(
    { ...body, show: film },
    engine,
    profile,
    'tv:' + token,
    key,
  )
}
