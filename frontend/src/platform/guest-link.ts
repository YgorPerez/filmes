// A guest on the Link da Sessão becomes a Pessoa (#399). Two posts, both
// from the link's pages, with no login:
//
// - `POST /participar/entrar`: "Não estou na lista" with her name. The
//   engine creates her, marks her the Session's guest and redoes the
//   Session with her (`joinSession`); she lands on the link as herself.
// - `POST /participar/importar/enviar`: her own Letterboxd or Trakt, by
//   profile name or by the exported ZIP, with no Dono's yes. Only a guest
//   of the open Session, still a Presente, imports, signed by the
//   Session's Dono (`guestImportAuthor`); the Session is then redone with
//   her taste (`redoForGuest`). Como foi posts the same forms after the
//   night (`importForGuest`, #1356).
//
// Each post revalidates the link (`resolveSessionLink`) with what the
// request carries and takes the Session from it, never from the form, and
// only takes a form of this site. Server only.

import {
  exportSource,
  guestImportAuthor,
  joinSession,
  redoForGuest,
  type Engine,
  type ErrorOutput,
} from '@filmes/engine'
import { field } from '#/content/form-fields'
import {
  guestImportPath,
  type GuestImportNotice,
  type GuestImportRefusal,
  type JoinRefusal,
} from '#/content/guest-link'
import {
  MAX_UPLOAD_BYTES,
  parseImport,
  type ImportRun,
} from '#/content/import-action'
import {
  sessionLinkHome,
  sessionLinkPath,
  sessionLinkSearch,
} from '#/content/session-link-address'
import { appLinkEngine, logEngineError } from './engine'
import { failureOf, seeOther } from './form-post'
import { importsFromEngine } from './imports'
import { fromThisSite } from './same-site'
import { serverEnv } from './server-env'
import { resolveSessionLink, type LinkPerson } from './session-link'

const refused = () => new Response('Origem recusada', { status: 403 })

/** Why the engine did not let her in, as the names' page says it. */
function joinRefusal(outcome: { output: ErrorOutput }): JoinRefusal {
  const { code, reason } = outcome.output.error
  if (reason === 'name_required' || reason === 'invalid_slug') return 'nome'
  if (reason === 'reserved_name' || code === 'person_exists') return 'existe'
  if (reason === 'name_too_long') return 'longo'
  if (code === 'quota_exceeded') return 'limite'
  logEngineError(outcome)
  return 'falha'
}

/** A name as the engine compares it: no case, one space between words. */
const folded = (name: string) =>
  name.trim().replace(/\s+/gu, ' ').toLocaleLowerCase('pt-BR')

/** The Presente, not a guest of the link, whose name or slug `name` is. */
function presentNamed(attendees: ReadonlyArray<LinkPerson>, name: string) {
  const wanted = folded(name)
  if (wanted === '') return undefined
  return attendees.find(
    (p) =>
      !p.guest && (folded(p.name) === wanted || folded(p.person) === wanted),
  )
}

/** `POST /participar/entrar`: she becomes a Pessoa and a Presente, and
 * goes to the link as herself; back to the names with `entrada` when her
 * name was refused. A link that no longer opens goes to its page, which
 * says so. */
export async function guestJoinAction(
  request: Request,
  engine: Engine,
  database: string,
  origin: string | undefined,
): Promise<Response> {
  if (!fromThisSite(request, origin)) return refused()
  const form = await request.formData()
  const search = sessionLinkSearch({
    sessao: field(form, 'sessao'),
    chave: field(form, 'chave'),
  })
  const link = await resolveSessionLink(search, engine, database, null)
  if (!link || !search.chave)
    return seeOther(sessionLinkHome(search) ?? '/participar')
  const names = sessionLinkPath(link.session, search.chave)
  const name = field(form, 'nome') ?? ''
  // A Presente's name (#1099): she is on the list already, by the button
  // above, so the engine is not asked. A guest of this Session goes on:
  // the engine puts her back.
  const present = presentNamed(link.attendees, name)
  if (present)
    return seeOther(
      `${names}&entrada=presente&quem=${encodeURIComponent(present.person)}`,
    )
  const joined = await engine.run(joinSession({ session: link.session, name }))
  if (joined.exitCode !== 0)
    return seeOther(`${names}&entrada=${joinRefusal(joined)}`)
  return seeOther(
    sessionLinkPath(link.session, search.chave, joined.output.person),
  )
}

/** The engine's reasons for an import she can fix from the page. */
const TRAKT_REFUSALS: Partial<Record<string, GuestImportRefusal>> = {
  trakt_user_missing: 'trakt-usuario',
  trakt_private: 'trakt-privado',
  trakt_off: 'trakt-off',
}

function importRefusal(outcome: { output: ErrorOutput }): GuestImportRefusal {
  const { code, reason } = outcome.output.error
  const trakt = reason === undefined ? undefined : TRAKT_REFUSALS[reason]
  if (trakt) return trakt
  switch (code) {
    case 'invalid_file':
    case 'missing_file':
      return 'arquivo'
    case 'missing_rss':
      return 'usuario'
    case 'source_unavailable':
      return 'fonte'
    default:
      logEngineError(outcome)
      return failureOf(outcome)
  }
}

/** What she sent, as the engine runs it: only her Letterboxd or Trakt, by
 * profile name or ZIP. */
async function guestRun(
  form: FormData,
): Promise<ImportRun | GuestImportRefusal> {
  // She answers for herself: no consent box.
  const action = await parseImport(form, true)
  if (action === 'arquivo' || action === 'usuario') return action
  if (action === 'trakt-usuario') return action
  if (typeof action === 'string') return 'pedido'
  if (action.kind === 'upload') {
    const source = exportSource(action.content)
    return source === 'letterboxd' || source === 'trakt'
      ? { ...action, kind: source }
      : 'origem'
  }
  if (action.kind === 'rss') return action
  if (action.kind === 'trakt-sync' && action.user !== null) return action
  return 'pedido'
}

const NOTICES: Partial<Record<string, GuestImportNotice>> = {
  repetido: 'repetido',
}

/** The guest the post's address names, on a link that still opens; else
 * where to go instead. */
async function guestLink(request: Request, engine: Engine, database: string) {
  const query = new URL(request.url).searchParams
  const search = sessionLinkSearch(Object.fromEntries(query))
  const link = await resolveSessionLink(search, engine, database, null)
  const guest = link?.selected?.guest ? link.selected.person : null
  return link && guest && search.chave
    ? { session: link.session, token: search.chave, guest }
    : (sessionLinkHome(search) ?? '/participar')
}

/** Her import, signed by the Session's Dono, and the open Session redone
 * when it brought Fatos; null when she is no guest of the Session. */
async function importAsGuest(
  engine: Engine,
  session: string,
  guest: string,
  run: ImportRun,
) {
  const author = await engine.run(guestImportAuthor({ session, person: guest }))
  if (author.exitCode !== 0) {
    logEngineError(author)
    return null
  }
  const done = await importsFromEngine(engine).run(guest, run, author.output)
  if (done.exitCode === 0 && done.output.facts > 0) {
    const redone = await engine.run(redoForGuest({ session, person: guest }))
    if (redone.exitCode !== 0) logEngineError(redone)
  }
  return done
}

/** A checked guest's post, from the link or from Como foi (#1356): her
 * Letterboxd or Trakt, back to `page` with what happened; to `gone` when
 * the engine no longer takes her as the Session's guest. */
export async function importForGuest(
  request: Request,
  engine: Engine,
  where: { session: string; guest: string; page: string; gone: string },
): Promise<Response> {
  const back = (fields: Record<string, string | number>) =>
    seeOther(
      `${where.page}&${new URLSearchParams(
        Object.entries(fields).map(([k, v]) => [k, String(v)]),
      )}`,
    )
  if (Number(request.headers.get('content-length')) > MAX_UPLOAD_BYTES)
    return back({ erro: 'grande' })
  const run = await guestRun(await request.formData())
  if (typeof run === 'string') return back({ erro: run })
  const done = await importAsGuest(engine, where.session, where.guest, run)
  if (done === null) return seeOther(where.gone)
  if (done.exitCode !== 0) return back({ erro: importRefusal(done) })
  const { notice, ratings = 0, seen = 0 } = done.output
  return back({
    feito: NOTICES[notice] ?? 'novo',
    notas: ratings,
    vistos: seen,
  })
}

/** `POST /participar/importar/enviar?sessao=…&chave=…&presente=…`: her
 * Letterboxd or Trakt, then the Session redone with it; back to the
 * import page with what happened. Only a guest of the open Session. */
export async function guestImportAction(
  request: Request,
  engine: Engine,
  database: string,
  origin: string | undefined,
): Promise<Response> {
  if (!fromThisSite(request, origin)) return refused()
  const link = await guestLink(request, engine, database)
  if (typeof link === 'string') return seeOther(link)
  const { session, token, guest } = link
  return importForGuest(request, engine, {
    session,
    guest,
    page: guestImportPath(session, token, guest),
    gone: sessionLinkPath(session, token, guest),
  })
}

// --- the app's -----------------------------------------------------------------

/** "Não estou na lista"'s route, for the app. */
export const serveGuestJoin = (request: Request) => {
  const { AUTH_DATABASE_PATH, APP_ORIGIN } = serverEnv()
  return guestJoinAction(
    request,
    appLinkEngine(),
    AUTH_DATABASE_PATH,
    APP_ORIGIN,
  )
}

/** A guest's import route, for the app. */
export const serveGuestImport = (request: Request) => {
  const { AUTH_DATABASE_PATH, APP_ORIGIN } = serverEnv()
  return guestImportAction(
    request,
    appLinkEngine(),
    AUTH_DATABASE_PATH,
    APP_ORIGIN,
  )
}
