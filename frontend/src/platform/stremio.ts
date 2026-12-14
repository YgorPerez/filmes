import type { StremioFormCommand } from '#/content/people-mutations'
import {
  type Result,
  authorize,
  identity,
  isResult,
  destination,
  rejected,
  failureOf,
} from './form-post'
// The Stremio add-on (#698) on the server: the add-on's own HTTP answers at
// `/stremio/<token>/...`, and the forms of a Pessoa's Stremio ficha.
//
// The add-on answers the manifest, her catalogs (the fixed three, and one
// per Prateleira by Clima and the Aposta, #1008) and `subtitles`,
// with no `stream`: it serves no video and links no source. A `subtitles`
// request is Stremio starting a film, which the engine records as an
// "abriu no Stremio" mark; the answer is always an empty list. The path
// carries the token, so the request log and Nginx's write `/stremio/-/...`
// (`server-env.ts`, `nginx/log-without-query.conf`). Server only.

import {
  isStremioCatalog,
  personView,
  stremioAnswer,
  stremioCatalog,
  stremioCatalogs,
  stremioConnect,
  stremioDisconnect,
  stremioOpened,
  stremioQuestions,
  stremioStatus,
  type Engine,
  type StremioCatalogEntry,
  type StremioQuestion,
} from '@filmes/engine'
import {
  pageOf,
  parseStremioAction,
  stremioBack,
  STREMIO_LINK_FRAGMENT,
} from '#/content/stremio'
import { appEngine, logEngineError } from './engine'
import type { Owner } from './owners'
import { ownerAuthor } from './people'

// --- the add-on --------------------------------------------------------------

/** Her manifest, with the catalogs she has today. */
const manifest = (catalogs: ReadonlyArray<StremioCatalogEntry>) => ({
  id: 'cloud.temestudo.cinema',
  version: '1.1.0',
  name: 'filmes',
  description:
    'Recomendados pra você, a Sessão de hoje e a sua lista. No dia seguinte, o filmes pergunta se você viu o que abriu.',
  resources: [
    'catalog',
    { name: 'subtitles', types: ['movie'], idPrefixes: ['tt'] },
  ],
  types: ['movie'],
  idPrefixes: ['tt'],
  catalogs: catalogs.map(({ id, name }) => ({ type: 'movie', id, name })),
  behaviorHints: { configurable: false, configurationRequired: false },
})

/** Stremio's apps fetch from any origin. */
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': '*',
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      ...CORS,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'private, no-store',
    },
  })

const notFound = () => json({ error: 'não encontrado' }, 404)

/** The preflight a browser-based Stremio may send first. */
export const stremioPreflight = () =>
  new Response(null, { status: 204, headers: CORS })

/** `catalog/movie/<id>.json` or `catalog/movie/<id>/<extra>.json`. */
const CATALOG = /^catalog\/movie\/([a-z0-9-]+)(?:\/[^/]*)?\.json$/
/** `subtitles/movie/<tt>.json` or with Stremio's extra
 * (`/videoHash=...&videoSize=....json`). */
const SUBTITLES = /^subtitles\/movie\/([^/]+?)(?:\/[^/]*)?\.json$/

/** One request to the add-on: `rest` is the path after the token. An
 * unknown token is 404 on every resource. */
export async function stremioAddon(
  engine: Engine,
  token: string,
  rest: string,
): Promise<Response> {
  if (rest === 'manifest.json') {
    const out = await engine.run(stremioCatalogs({ token }))
    if (out.exitCode === 0) return json(manifest(out.output.catalogs))
    if (out.output.error.code !== 'unknown_target') logEngineError(out)
    return notFound()
  }
  const catalog = CATALOG.exec(rest)?.[1]
  if (catalog !== undefined) {
    if (!isStremioCatalog(catalog)) return notFound()
    const out = await engine.run(stremioCatalog({ token, catalog }))
    if (out.exitCode !== 0) {
      if (out.output.error.code !== 'unknown_target') logEngineError(out)
      return out.output.error.code === 'unknown_target'
        ? notFound()
        : json({ metas: [] })
    }
    return json({
      metas: out.output.films.map((film) => ({
        id: film.id,
        type: 'movie',
        name: film.title,
        ...(film.poster !== null && { poster: film.poster }),
        ...(film.year !== null && { releaseInfo: String(film.year) }),
      })),
    })
  }
  const opened = SUBTITLES.exec(rest)?.[1]
  if (opened !== undefined) {
    const out = await engine.run(
      stremioOpened({ token, film: decodeURIComponent(opened) }),
    )
    if (out.exitCode !== 0 && out.output.error.code === 'unknown_target')
      return notFound()
    if (out.exitCode !== 0) logEngineError(out)
    return json({ subtitles: [] })
  }
  return notFound()
}

export const serveStremioAddon = (token: string, rest: string) =>
  stremioAddon(appEngine(), token, rest)

// --- her ficha and the questions ---------------------------------------------

/** What her Stremio ficha shows. */
export type StremioPanel = {
  readonly connected: boolean
  readonly since: string | null
  /** False on another Dono's page: her add-on is hers to make. */
  readonly editable: boolean
  readonly questions: StremioQuestions
}

/** Her open Perguntas do Stremio, and the day they are asked on. */
export type StremioQuestions = {
  readonly today: string
  readonly list: ReadonlyArray<StremioQuestion>
}

/** Her open Perguntas do Stremio; none when the engine refused (logged). */
async function stremioQuestionsOf(
  engine: Engine,
  person: string,
): Promise<StremioQuestions> {
  const out = await engine.run(stremioQuestions({ person }))
  if (out.exitCode === 0)
    return { today: out.output.today, list: out.output.questions }
  logEngineError(out)
  return { today: '', list: [] }
}

/** Whether a Pessoa is another Dono than the viewer, or null when the
 * engine does not find her. */
const isOtherOwner = async (engine: Engine, slug: string, viewer: string) => {
  if (slug === viewer) return false
  const view = await engine.run(personView(slug))
  return view.exitCode === 0 ? view.output.owner : null
}

/** Her Stremio ficha, as `viewer` sees it; null when the engine cannot
 * say. */
export async function stremioPanel(
  engine: Engine,
  slug: string,
  viewer: string,
): Promise<StremioPanel | null> {
  const status = await engine.run(stremioStatus({ person: slug }))
  if (status.exitCode !== 0) {
    logEngineError(status)
    return null
  }
  const other = await isOtherOwner(engine, slug, viewer)
  return {
    connected: status.output.connected,
    since: status.output.since,
    editable: other === false,
    questions:
      other === false
        ? await stremioQuestionsOf(engine, slug)
        : { today: '', list: [] },
  }
}

/** `POST /pessoas/<slug>/stremio`: connects, disconnects or answers a
 * question, in a commit the logged-in Dono signs, for herself or for a
 * Pessoa who is no Dono. A new link comes back in the fragment only. */
export async function stremioFormAction(
  request: StremioFormCommand,
  slug: string,
  owner: Owner | null,
  engine: Engine,
  origin: string | undefined,
): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const action = parseStremioAction(request.data)
  if (action === null) return rejected('Pedido inválido', 400)
  const back = action.kind === 'answer' ? action.back : 'pagina'
  const answer = (said: Parameters<typeof stremioBack>[2]) =>
    destination(stremioBack(slug, poster.person, said, back))
  const other = await isOtherOwner(engine, slug, poster.person)
  if (other === null) return rejected('Pessoa desconhecida', 404)
  if (other) return answer('outra-dona')
  const author = ownerAuthor(poster)
  const options = { owner: poster.person }
  if (action.kind === 'connect') {
    const out = await engine.run(
      stremioConnect({ person: slug, author }),
      options,
    )
    if (out.exitCode !== 0) return answer(failureOf(out))
    return destination(
      `${pageOf(slug, poster.person)}?stremio=conectado#${STREMIO_LINK_FRAGMENT}${out.output.token}`,
    )
  }
  if (action.kind === 'disconnect') {
    const out = await engine.run(
      stremioDisconnect({ person: slug, author }),
      options,
    )
    return answer(out.exitCode === 0 ? 'desconectado' : failureOf(out))
  }
  const out = await engine.run(
    stremioAnswer({
      person: slug,
      film: action.film,
      author,
      ...(action.rating !== null && { rating: action.rating }),
    }),
    options,
  )
  if (out.exitCode === 0)
    return answer(out.output.seen ? 'respondido' : 'nao-viu')
  if (out.output.error.code === 'unknown_target') return answer('sem-pergunta')
  return answer(failureOf(out))
}

// --- the app's -----------------------------------------------------------------

export const appStremioPanel = (slug: string, viewer: string) =>
  stremioPanel(appEngine(), slug, viewer)

export const appStremioQuestions = (person: string) =>
  stremioQuestionsOf(appEngine(), person)

export const serveStremioForm = async (
  request: StremioFormCommand,
  slug: string,
) => {
  const { owner, origin } = await identity(request.http)
  return stremioFormAction(request, slug, owner, appEngine(), origin)
}
