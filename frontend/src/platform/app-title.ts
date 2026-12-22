import {
  filmPage,
  personRate,
  personSeenOf,
  tvTitles,
  type Engine,
  type Outcome,
} from '@filmes/engine'
import type { TitleActionDone, TitlePage } from '@filmes/finder/title-page'
import { parseFilmAction, type FilmAction } from '#/content/person-action'
import { FILM_ACTIONS } from '#/ui/film-declared'
import { episodeKey, changeEpisodes } from './episode-marks'
import { missing, reply, unavailable } from './app-reply'
import { runFilmAction } from './film-action'
import { ownerAuthor, peopleFromEngine, type Acting } from './people'
import { personalShowProgress, titlePage, type Log } from './title-page'

// The title page on the phone and the TV (#2153): `titulo` reads the view
// model the web's `/filme` reads, for one profile of the paired Casa, and
// `acao` runs Dar nota, Quero ver, Tirar da lista, Nunca mais and Tirar o Veto as
// she would on the web, and Vi sem nota (#2841) as Dar notas does, answering
// with the page again. Only a member of the Casa, unlocked; a child sees no title above her age's Classificação,
// in the page or among its related films. Server only.

/** A request of the app for one profile and one title. */
type Asked = { readonly person: string; readonly film: string }

const FILM = /^tt\d+$/

/** The profile and the title of `body`, or null when it holds neither. */
export function askedOf(body: Record<string, unknown>): Asked | null {
  const { person, film } = body
  return typeof person === 'string' &&
    typeof film === 'string' &&
    FILM.test(film)
    ? { person, film }
    : null
}

/** Her page of the title, read through the TV's grant. */
async function pageFor(
  engine: Engine,
  token: string,
  { person, film }: Asked,
  log: Log,
): Promise<TitlePage | 'unknown' | null | Outcome<never>> {
  let refused: Outcome<never> | null = null
  const page = await titlePage(engine, film, person, {
    log,
    allowed: async (ids) => {
      const kept = await engine.run(tvTitles(token, person, ids))
      if (kept.exitCode === 0) return kept.output
      refused ??= kept
      return []
    },
  })
  return refused ?? page
}

/** `pageFor`'s answer as the app hears it; `refused` says why the grant
 * failed, as the other TV reads do. */
function pageReply(
  page: Awaited<ReturnType<typeof pageFor>>,
  refused: (outcome: Outcome<never>) => Response,
  done?: (page: TitlePage) => unknown,
) {
  if (page === null) return unavailable()
  if (page === 'unknown') return missing()
  if ('exitCode' in page) return refused(page)
  return reply(done ? done(page) : page)
}

/** `titulo`: the title page as the profile sees it. */
export async function appTitle(
  engine: Engine,
  token: string,
  asked: Asked,
  log: Log,
  refused: (outcome: Outcome<never>) => Response,
) {
  return pageReply(await pageFor(engine, token, asked, log), refused)
}

/** Vi sem nota, from a card's menu and Dar notas (#2841). */
const SEEN_ACTION = 'vi-sem-nota'

/** The actions of the page the app offers. */
const APP_ACTIONS = new Set([
  'nota',
  'quero-ver',
  'tirar-da-lista',
  'vetar',
  'remover-veto',
])

type AppAction = Extract<
  FilmAction,
  { kind: 'rate' | 'want' | 'unwant' | 'veto' | 'unveto' }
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

const NOTICE_OF = {
  rate: 'nota',
  want: 'na-lista',
  unwant: 'fora-da-lista',
  veto: 'vetado',
  unveto: 'veto-removido',
} as const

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
  if (!action && !episodes && !seen)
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
    FILM_ACTIONS.notices[
      done.output === 'igual' ? 'igual' : NOTICE_OF[action.kind]
    ]
  return pageReply(
    await pageFor(engine, token, asked, log),
    refused,
    (page): TitleActionDone => ({ notice, page }),
  )
}

/** Vi sem nota: Dar notas' own write (`personRate`), a Já visto with no
 * Nota and no day she watched it. A title she has seen already, with a
 * Nota or not, stays as it is, so a second press adds nothing. */
async function seenAction(
  engine: Engine,
  token: string,
  profile: Acting,
  asked: Asked,
  log: Log,
  refused: (outcome: Outcome<never>) => Response,
) {
  const { person, film } = asked
  const owner = { owner: person }
  const marks = await engine.run(personSeenOf({ person, films: [film] }), owner)
  if (marks.exitCode !== 0) return refused(marks)
  const already = marks.output[film] !== undefined
  if (!already) {
    const author = ownerAuthor(profile)
    const input = { person, ratings: [], seen: [film], author }
    const done = await engine.run(personRate(input), owner)
    if (done.exitCode !== 0) {
      log(done)
      return reply({ error: 'refused' }, 409)
    }
  }
  const notice = already ? FILM_ACTIONS.notices.igual : 'Salvo como visto.'
  return pageReply(
    await pageFor(engine, token, asked, log),
    refused,
    (page): TitleActionDone => ({ notice, page }),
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
