import type { GuestJoinCommand } from '#/content/link-input'
import type { MutationFields } from '#/content/form-fields'
import {
  type Mutation,
  type Result,
  destination,
  rejected,
  failureOf,
} from './form-post'
// A guest on the Link da Sessão becomes a Pessoa (#399). Two posts, both
// from the link's pages, with no login:
//
// - `POST /participar/entrar`: "Não estou na lista" with her name. The
//   engine creates her, marks her the Session's guest and redoes the
//   Session with her (`joinSession`); she lands on "Traga o seu gosto"
//   as herself, the step before anything else (#1490).
// - `POST /participar/importar/enviar`: her own Letterboxd or Trakt, by
//   profile name or by the exported ZIP, or a file of any other source of
//   the Importar (IMDb, Netflix, TV Time, Simkl, a mapped CSV; #1490),
//   with no Dono's yes. Only a guest of the open Session, still a
//   Presente, imports, signed by the Session's Dono (`guestImportAuthor`);
//   the Session is then redone with her taste (`redoForGuest`) and she
//   goes back to her films. Como foi posts the same forms after the night
//   (`importForGuest`, #1356).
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
import type { CsvPreviewAnswer, CsvPreviewRequest } from '#/content/csv-map'
import {
  guestImportPath,
  type GuestImportForm,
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
import { csvPreview, importsFromEngine } from './imports'
import { fromThisSite } from './same-site'
import { serverEnv } from './server-env'
import { resolveSessionLink, type LinkPerson } from './session-link'

const refused = () => rejected('Origem recusada', 403)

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
  request: GuestJoinCommand,
  engine: Engine,
  database: string,
  origin: string | undefined,
): Promise<Result> {
  if (!fromThisSite(request, origin)) return refused()
  const form = request.data
  const search = sessionLinkSearch({
    sessao: form.session?.trim() || undefined,
    chave: form.token?.trim() || undefined,
  })
  const link = await resolveSessionLink(search, engine, database, null)
  if (!link || !search.chave)
    return destination(sessionLinkHome(search) ?? '/participar')
  const names = sessionLinkPath(link.session, search.chave)
  const name = form.name?.trim() ?? ''
  // A Presente's name (#1099): she is on the list already, by the button
  // above, so the engine is not asked. A guest of this Session goes on:
  // the engine puts her back.
  const present = presentNamed(link.attendees, name)
  if (present)
    return destination(
      `${names}&entrada=presente&quem=${encodeURIComponent(present.person)}`,
    )
  const joined = await engine.run(joinSession({ session: link.session, name }))
  if (joined.exitCode !== 0)
    return destination(`${names}&entrada=${joinRefusal(joined)}`)
  // Her taste first (#1490): the step before the Escolha de grupo, the
  // par a par and Quem já viu?.
  return destination(
    guestImportPath(link.session, search.chave, joined.output.person, {
      start: true,
    }),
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

/** What she sent, as the engine runs it: her Letterboxd or Trakt by
 * profile name, a file of any source the Importar reads (#1490), or a CSV
 * with its mapping. */
async function guestRun(
  form: MutationFields,
): Promise<ImportRun | GuestImportRefusal> {
  // She answers for herself: no consent box.
  const action = await parseImport(form, true)
  if (action === 'arquivo' || action === 'usuario') return action
  if (action === 'trakt-usuario') return action
  if (typeof action === 'string') return 'pedido'
  if (action.kind === 'upload') {
    const source = exportSource(action.content)
    return source === null ? 'origem' : { ...action, kind: source }
  }
  if (action.kind === 'rss' || action.kind === 'csv') return action
  if (action.kind === 'trakt-sync' && action.user !== null) return action
  return 'pedido'
}

const NOTICES: Partial<Record<string, GuestImportNotice>> = {
  repetido: 'repetido',
}

/** Whether `value` names a form of the fold of other sources (#1490). */
const isImportForm = (value: string | null): value is GuestImportForm =>
  value === 'outro' || value === 'csv'

/** The guest the post's address names, on a link that still opens; else
 * where to go instead. */
async function guestLink(request: Mutation, engine: Engine, database: string) {
  const query = request.search
  const search = sessionLinkSearch(Object.fromEntries(query))
  const link = await resolveSessionLink(search, engine, database, null)
  const guest = link?.selected?.guest ? link.selected.person : null
  const from = query.get('de')
  return link && guest && search.chave
    ? {
        session: link.session,
        token: search.chave,
        guest,
        start: query.get('inicio') === '1',
        from: isImportForm(from) ? from : undefined,
      }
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

/** `page` with `fields` in its query. */
const withFields = (page: string, fields: Record<string, string | number>) =>
  destination(
    `${page}&${new URLSearchParams(
      Object.entries(fields).map(([k, v]) => [k, String(v)]),
    )}`,
  )

/** A checked guest's post, from the link or from Como foi (#1356): her
 * taste, back to `page` with what happened, or to `films` once it ran,
 * when given (the link, #1490); to `gone` when the engine no longer takes
 * her as the Session's guest. */
export async function importForGuest(
  request: Mutation,
  engine: Engine,
  where: {
    session: string
    guest: string
    page: string
    gone: string
    films?: string
  },
): Promise<Result> {
  const back = (fields: Record<string, string | number>) =>
    withFields(where.page, fields)
  if (Number(request.headers.get('content-length')) > MAX_UPLOAD_BYTES)
    return back({ erro: 'grande' })
  const run = await guestRun(request.fields)
  if (typeof run === 'string') return back({ erro: run })
  const done = await importAsGuest(engine, where.session, where.guest, run)
  if (done === null) return destination(where.gone)
  if (done.exitCode !== 0) return back({ erro: importRefusal(done) })
  const { notice, ratings = 0, seen = 0 } = done.output
  const brought = NOTICES[notice] ?? 'novo'
  if (where.films)
    return withFields(where.films, {
      trouxe: brought,
      notas: ratings,
      filmes: seen,
    })
  return back({ feito: brought, notas: ratings, vistos: seen })
}

/** `POST /participar/importar/enviar?sessao=…&chave=…&presente=…`: her
 * Letterboxd or Trakt, then the Session redone with it; back to the
 * import page with what happened. Only a guest of the open Session. */
export async function guestImportAction(
  request: Mutation,
  engine: Engine,
  database: string,
  origin: string | undefined,
): Promise<Result> {
  if (!fromThisSite(request, origin)) return refused()
  const link = await guestLink(request, engine, database)
  if (typeof link === 'string') return destination(link)
  const { session, token, guest, start, from } = link
  const films = sessionLinkPath(session, token, guest)
  return importForGuest(request, engine, {
    session,
    guest,
    page: guestImportPath(session, token, guest, { start, from }),
    gone: films,
    films,
  })
}

/** A mapped CSV's preview for the guest the link chose (#1490): the
 * Importar's, nothing written, for her and only on a link that still
 * takes her as its guest. */
async function guestCsvPreview(
  request: CsvPreviewRequest & { link: Record<string, unknown> },
  engine: Engine,
  database: string,
): Promise<CsvPreviewAnswer> {
  const search = sessionLinkSearch(request.link)
  const link = await resolveSessionLink(search, engine, database, null)
  const guest = link?.selected?.guest ? link.selected.person : null
  if (!guest) return { ok: false, message: 'Este link não abre mais.' }
  const { link: _link, ...asked } = request
  return csvPreview({ ...asked, person: guest }, importsFromEngine(engine))
}

// --- the app's -----------------------------------------------------------------

/** "Não estou na lista"'s route, for the app. */
export const serveGuestJoin = (request: GuestJoinCommand) => {
  const { AUTH_DATABASE_PATH, APP_ORIGIN } = serverEnv()
  return guestJoinAction(
    request,
    appLinkEngine(),
    AUTH_DATABASE_PATH,
    APP_ORIGIN,
  )
}

/** The guest's CSV preview, for the app. */
export const appGuestCsvPreview = (
  request: CsvPreviewRequest & { link: Record<string, unknown> },
) => guestCsvPreview(request, appLinkEngine(), serverEnv().AUTH_DATABASE_PATH)

/** A guest's import route, for the app. */
export const serveGuestImport = (request: Mutation) => {
  const { AUTH_DATABASE_PATH, APP_ORIGIN } = serverEnv()
  return guestImportAction(
    request,
    appLinkEngine(),
    AUTH_DATABASE_PATH,
    APP_ORIGIN,
  )
}
