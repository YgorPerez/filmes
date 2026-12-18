import { tvTitleAccess, type Engine, type ErrorOutput } from '@filmes/engine'
import type { TitlePage } from '@filmes/finder/title-page'
import { parseFilmAction } from '#/content/person-action'
import type { FilmActionInput } from '#/content/gallery'
import { FILM_ACTIONS } from '#/ui/film-declared'
import { personFilmAction } from './film-actions'
import { peopleFromEngine } from './people'
import { titlePage } from './title-page'

// The title page on the phone and the TV (#2153): a paired device reads
// `titulo`, the same view model the web's `/filme` reads, for one of the
// Casa's profiles, and `acao` runs Quero ver, a Nota or a Veto on it as
// that profile, answering the page again. Server only.

/** What the endpoint answers, and with which status. */
export type TitleReply = { status: number; body: unknown }

const reply = (body: unknown, status = 200): TitleReply => ({ status, body })
const invalid = () => reply({ error: 'invalid_request' }, 400)
const notFound = () => reply({ error: 'not_found' }, 404)
const unavailable = () => reply({ error: 'unavailable' }, 503)

const FILM = /^tt\d+$/

/** The profile's name when the device may open `film` for her: a member
 * not behind a PIN, and a title her age allows; else the reply. */
async function access(
  engine: Engine,
  token: string,
  person: unknown,
  film: unknown,
): Promise<{ person: string; film: string; name: string } | TitleReply> {
  if (typeof person !== 'string' || typeof film !== 'string') return invalid()
  if (!FILM.test(film)) return invalid()
  const read = await engine.run(tvTitleAccess(token, person, [film]))
  if (read.exitCode !== 0)
    return read.output.error.code === 'invalid_usage'
      ? invalid()
      : reply({ error: 'unauthorized' }, 401)
  if (!read.output.allowed.includes(film)) return notFound()
  return { person, film, name: read.output.name }
}

/** The page for her, its related films kept to what her age allows. */
async function pageFor(
  engine: Engine,
  token: string,
  person: string,
  film: string,
): Promise<TitlePage | TitleReply> {
  const page = await titlePage(engine, film, person)
  if (page === 'unknown') return notFound()
  if (page === null) return unavailable()
  if (!page.related) return page
  const ids = page.related.flatMap((group) => group.films.map((f) => f.id))
  const read = await engine.run(tvTitleAccess(token, person, ids))
  const allowed = new Set(read.exitCode === 0 ? read.output.allowed : [])
  const related = page.related
    .map((group) => ({
      ...group,
      films: group.films.filter((f) => allowed.has(f.id)),
    }))
    .filter((group) => group.films.length > 0)
  const { related: _all, ...rest } = page
  return related.length ? { ...rest, related } : rest
}

const isReply = (value: object): value is TitleReply =>
  'status' in value && 'body' in value

/** `titulo`: the page of `film` for the profile `person`. */
export async function titleRequest(
  engine: Engine,
  token: string,
  { person, film }: Record<string, unknown>,
): Promise<TitleReply> {
  const allowed = await access(engine, token, person, film)
  if (isReply(allowed)) return allowed
  const page = await pageFor(engine, token, allowed.person, allowed.film)
  return isReply(page) ? page : reply(page)
}

/** What the app's title page may ask: Quero ver, a Nota, a Veto. */
const APP_ACTIONS = new Set([
  'quero-ver',
  'tirar-da-lista',
  'nota',
  'vetar',
  'remover-veto',
])

/** The form fields of an `acao`, strings only. */
function formOf(action: unknown): FilmActionInput | null {
  if (typeof action !== 'object' || action === null) return null
  const fields = Object.entries(action)
  if (!fields.every(([, value]) => typeof value === 'string')) return null
  const form = Object.fromEntries(fields) as FilmActionInput
  return APP_ACTIONS.has(form.action ?? '') ? form : null
}

/** `acao`: runs the action as the profile on herself, and answers what
 * happened in words with the page again. */
export async function titleActionRequest(
  engine: Engine,
  token: string,
  { person, film, action }: Record<string, unknown>,
  log: (failed: { output: ErrorOutput }) => void,
): Promise<TitleReply> {
  const allowed = await access(engine, token, person, film)
  if (isReply(allowed)) return allowed
  const form = formOf(action)
  const parsed = form && parseFilmAction(form)
  if (!parsed || parsed.kind === 'unsee' || parsed.kind === 'restore')
    return invalid()
  const owner = {
    person: allowed.person,
    name: allowed.name,
    email: '',
    admin: false,
  }
  const answer = await personFilmAction(
    peopleFromEngine(engine),
    owner,
    parsed,
    allowed.film,
    log,
  )
  const page = await pageFor(engine, token, allowed.person, allowed.film)
  if (isReply(page)) return page
  const message =
    'notice' in answer
      ? FILM_ACTIONS.notices[answer.notice]
      : FILM_ACTIONS.refusals[answer.refusal]
  return reply({ page, message, ...('refusal' in answer && { refused: true }) })
}
