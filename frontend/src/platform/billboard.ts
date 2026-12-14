import type { PairwiseAnswerCommand, VotesCommand } from '#/content/link-input'
import type {
  PairwiseDecisionCommand,
  ReplyCommand,
} from '#/content/billboard-input'
import {
  type Result,
  authorize,
  identity,
  isResult,
  destination,
  failureOf,
} from './form-post'
// The Cartaz [billboard] on the web (#114): a Session's page shows the
// engine's `billboardModel`, and the Cartaz's Enviar posts its text to
// `/sessoes/<id>/responder`. There the reply is recorded as the logged-in
// Dono (`answerBillboard`); when a film left the screen (Já vi, Trocar),
// acrescentar came or the Dono chose other Climas or another Painel (#495),
// the Recomendação is redone with the films that stay (`recommendSession`
// with `keep`, from the request the current version asked,
// `sessionRedoRequest`, and the Climas and the Painel the reply chose, with
// the films the Dono brought back past a tag Restrição, #538). The page then
// shows the new version: the
// kept films at their number, and on top how many left and came in.
//
// The acrescentar is read by the Leitura do pedido (#200) and what it
// understood goes into the redo request (the engine's `ADDITION_FIELDS` and
// `withAddition`): Presentes and Climas added, a Restrição added or
// replacing the same one, a Parecido replacing the one there; how many
// films, the Regra and "de" are not read from it. An acrescentar with
// nothing understood redoes nothing by itself. A list filter it reads
// ("nada de animação", #1073) is not applied either: the page says so and
// leads to Editar o pedido filled with it (#1221). An exclusion that is
// the only thing left unread applies in one tap, "Tirar animação e
// refazer" (`confirmar=filtros`, #1411): the reading then takes the list
// filters too, and the redo merges them as the filter sheet does.
// It is never read for taste: gosto permanente is written only after the
// Dono's yes, and on the web that yes is hers on the Pessoa's page. The
// page says so. Server only.

import {
  ADDITION_FIELDS,
  answerBillboard,
  billboard,
  readRequest,
  recommendSession,
  sessionRedoRequest,
  withAddition,
  type Billboard,
  type Engine,
  sessionDeletion,
  type WaitingAnswers,
  type ErrorOutput,
  type Outcome,
  readVisiblePeople,
} from '@filmes/engine'
import type { ReplyRefusal, SessionNotice } from '#/content/billboard-reply'
import type { SessionLinkSearch } from '#/content/session-link-address'
import { ownNominatePath } from '#/content/nominate-address'
import { ownVotePath } from '#/content/session-votes-address'
import { appEngine, appLinkEngine, logEngineError } from './engine'
import { appNotes, type Note, type Notes } from './notes'
import { isSetupWarning } from '#/content/plain-warning'
import {
  pairwiseAnswerAction,
  pairwiseDecisionAction,
  pairwisePage,
  pairwiseWaiting,
} from './pairwise'
import { pageReading, type PageReading } from './reading'
import { serverEnv } from './server-env'
import {
  closedSessionLink,
  issueSessionLink,
  joinCodeFor,
  resolveSessionLink,
} from './session-link'
import {
  saveNoByLink,
  settledWrites,
  swipeTutorialDoneByLink,
  undoNoByLink,
  voteAction,
  voteBatch,
  voteDeck,
} from './session-votes'
import { sessionPage, sessionsFromEngine, type Sessions } from './sessions'
import type { SessionItem } from './sessions'
import { cartazWanted } from './household-list'
import type { WantedList } from './household-list-wanted'

/** What a reply did: redone or only noted, and what to tell the Dono. */
export type ReplyDone = { regenerated: boolean; note: Note }

/** What the Cartaz needs from the engine. */
export interface Billboards {
  /** The Cartaz of the Session and the sources' warnings. */
  model(id: string): Promise<Outcome<{ model: Billboard; warnings: string[] }>>
  /** Records the reply as the Dono `owner` (a slug) and, if it asks,
   * redoes the Recomendação. `stage` says which step failed. */
  answer(
    id: string,
    text: string,
    owner: string,
    options?: { readonly filters?: boolean },
  ): Promise<Outcome<ReplyDone> & { stage?: 'answer' | 'redo' }>
  /** The runs of words of an acrescentar the Leitura do pedido does not
   * take (#272), read before anything is recorded; none when the engine
   * cannot read it here. `filters`: the ones it read as a list filter
   * ("nada de animação"), which only Editar o pedido applies (#1221), or
   * the reply's own button, for an exclusion (#1411). */
  unread?(addition: string, owner: string): Promise<UnreadAddition>
}

/** The acrescentar's words left out of the redo: not understood, or a
 * list filter (#1073), which the acrescentar does not apply (#1221). */
export type UnreadAddition = {
  readonly words: readonly string[]
  readonly filters: readonly string[]
  /** What the list filters take out, as the Cartaz names it ("animação"),
   * when every one of them only excludes (#1411); empty otherwise. */
  readonly excluded: readonly string[]
}

/** What an understood list filter takes out ("sem Animação" is
 * "animação"), or null when it also includes or is "só de uma tag". */
const excludedOf = (item: {
  readonly label: string
  readonly request: { readonly filters?: { readonly include?: unknown } }
}): string[] | null => {
  const { filters } = item.request
  if (!filters || filters.include || !item.label.startsWith('sem ')) return null
  return item.label
    .slice('sem '.length)
    .split(', ')
    .map((name) => name.charAt(0).toLocaleLowerCase('pt-BR') + name.slice(1))
}

/** The reading of an acrescentar asks for the list filters too, only to
 * tell them apart from the words not understood (#1221). */
const UNREAD_FIELDS = [...ADDITION_FIELDS, 'filters'] as const

/** The Cartaz as `viewer` (the logged-in Dono's slug) sees it: she is
 * "Você". */
export function billboardsFromEngine(
  engine: Engine,
  viewer: string | null = null,
): Billboards {
  const run = engine.run
  return {
    async model(id) {
      const made = await run(
        billboard({ session: id }),
        viewer === null ? {} : { owner: viewer },
      )
      if (made.exitCode !== 0) return made
      return {
        exitCode: 0,
        output: {
          model: made.output.billboard,
          warnings: [...made.output.warnings],
        },
      }
    },
    async unread(addition, owner) {
      const read = await run(
        readRequest({ text: addition, fields: UNREAD_FIELDS }),
        { owner },
      )
      if (read.exitCode !== 0) {
        logEngineError(read)
        return { words: [], filters: [], excluded: [] }
      }
      const { notUnderstood, understood } = read.output
      const filters = understood.filter((item) => item.field === 'filters')
      const excluded = filters.map(excludedOf)
      return {
        words: notUnderstood,
        filters: filters.map((item) => item.words),
        excluded: excluded.every((names) => names !== null)
          ? [...new Set(excluded.flat())]
          : [],
      }
    },
    async answer(id, text, owner, options = {}) {
      // Each engine call in a function of its own, so `Server-Timing`
      // names it (#1084): `replyMarks`, `replyAddition`, `redoRequest`,
      // `redoList`.
      const replyMarks = () =>
        run(answerBillboard({ session: id, text }), { owner })
      const reply = await replyMarks()
      if (reply.exitCode !== 0) return { ...reply, stage: 'answer' }
      const { keep, moods, panel, dropped, warnings, addition, comments } =
        reply.output
      const { bringBack } = reply.output
      // "Tirar animação e refazer" applies the list filters too (#1411).
      const fields = options.filters ? UNREAD_FIELDS : ADDITION_FIELDS
      const replyAddition = (words: string) =>
        run(readRequest({ text: words, fields }), { owner })
      const read = addition === null ? null : await replyAddition(addition)
      if (read !== null && read.exitCode !== 0) logEngineError(read)
      const reading = read?.exitCode === 0 ? read.output : null
      const note = (more: readonly string[] = []): Note => ({
        warnings: [...warnings, ...more],
        addition,
        ...(reading && { reading: pageReading(reading) }),
      })
      // The web decides here, by the Leitura do pedido (#184, 2026-11-26):
      // an acrescentar with nothing understood and no film dropped does not
      // redo. The MCP keeps `answerBillboard`'s own `regenerate`, since
      // there Claude reads the acrescentar.
      const regenerate =
        dropped.length > 0 ||
        moods !== null ||
        bringBack.length > 0 ||
        panel !== null ||
        (reading?.understood.length ?? 0) > 0
      if (!regenerate)
        return { exitCode: 0, output: { regenerated: false, note: note() } }
      const redoRequest = () => run(sessionRedoRequest(id))
      const asked = await redoRequest()
      if (asked.exitCode !== 0) return { ...asked, stage: 'redo' }
      const chosen = {
        ...asked.output,
        ...(moods !== null && { moods: [...moods] }),
        ...(panel !== null && { panel }),
      }
      const redoList = (request: Parameters<typeof recommendSession>[0]) =>
        run(recommendSession(request), { owner })
      const redone = await redoList({
        ...(reading ? withAddition(chosen, reading.request) : chosen),
        keep: [keep.join(',')],
        // Trazer de volta (#538): the films come in at the end.
        ...(bringBack.length > 0 && { bringBack: [...bringBack] }),
        refillComments: comments.flatMap(({ comment }) => comment ?? []),
      })
      if (redone.exitCode !== 0) return { ...redone, stage: 'redo' }
      return {
        exitCode: 0,
        output: { regenerated: true, note: note(redone.output.warnings) },
      }
    },
  }
}

/** What `/sessoes/<id>` shows: the Session, its Cartaz (null when the
 * engine could not make it: the reason is in the log), and what the last
 * reply or the form had to say. */
export type CartazPage = {
  session: SessionItem
  billboard: Billboard | null
  warnings: string[]
  addition: string | null
  /** What the reading made of the acrescentar (#200). */
  reading?: PageReading
  sessionLink?: string | null
  /** The code typed on `/participar` instead of the link (#646), with it. */
  joinCode?: string | null
  /** Her own swipe on the link, for the Cartaz's Votar (#376): only for
   * a Dono among the Presentes. With the JavaScript, Votar opens the
   * same-phone turns instead (#1530); the link is the way before it. */
  voteLink?: string | null
  /** She sent her Votos. */
  voted?: boolean
  /** Her own Indicação on the link (#506), as `voteLink`. */
  nominateLink?: string | null
  deletion?: { hasFacts: boolean }
  /** The Presentes' Perguntas par a par that wait for the Dono (#181). */
  pairwise?: ReadonlyArray<WaitingAnswers>
  /** The Presentes whose page the Conta opens (#1090, #516): the head
   * links only these. Absent, every one. */
  personPages?: ReadonlyArray<string>
  /** Back from her own reply (`?desde=`): the version it answered, for
   * "Refeito" (#1092). */
  since?: number
  /** The Lista da Casa lists each card toggles (#502), folded into the
   * Session page load to avoid a sequential RPC. */
  wanted?: WantedList[]
}

export async function cartazPage(
  id: string,
  note: string | undefined,
  sessions: Sessions,
  billboards: Billboards,
  notes: Notes,
): Promise<CartazPage | 'unknown' | null> {
  const [session, made] = await Promise.all([
    sessionPage(id, sessions),
    billboards.model(id),
  ])
  if (session === null || session === 'unknown') return session
  if (made.exitCode !== 0) logEngineError(made)
  const recalled = notes.recall(note)
  const warnings = [
    ...(recalled?.warnings ?? []),
    ...(made.exitCode === 0 ? made.output.warnings : []),
  ]
  logSetupWarnings(warnings)
  return {
    session,
    billboard: made.exitCode === 0 ? made.output.model : null,
    warnings: [...new Set(warnings)],
    addition: recalled?.addition ?? null,
    ...(recalled?.reading && { reading: recalled.reading }),
  }
}

/** The setup warnings already in the log: once per process each. */
const loggedSetup = new Set<string>()

/** A source with no key: the Cartaz says it in plain words (#1036), and
 * the variable to set goes to the server's log, once. */
function logSetupWarnings(warnings: readonly string[]) {
  for (const warning of warnings) {
    if (!isSetupWarning(warning) || loggedSetup.has(warning)) continue
    loggedSetup.add(warning)
    console.warn(`engine: ${warning}`)
  }
}

/** Why the reply was refused. */
function refusalOf(
  outcome: { output: ErrorOutput },
  stage: 'answer' | 'redo' | undefined,
): ReplyRefusal {
  const { code } = outcome.output.error
  if (stage === 'answer' && code === 'invalid_usage') return 'texto'
  if (code === 'closed_session') return 'fechada'
  logEngineError(outcome)
  return stage === 'redo' ? 'regerar' : failureOf(outcome)
}

/** The version a reply's text answers: its header, `#cartaz <id> v<n>`. */
const repliedVersion = (text: string): number | null => {
  const version = /^#cartaz \S+ v(\d+)\b/u.exec(text.trim())?.[1]
  return version === undefined ? null : Number(version)
}

/** The page's query that asks about the acrescentar's words the reading
 * does not take (`erro=leitura`), or null when there is none to ask. */
async function unreadQuery(
  addition: string | undefined | null,
  owner: string,
  billboards: Billboards,
): Promise<string | null> {
  if (typeof addition !== 'string' || addition.trim() === '') return null
  if (!billboards.unread) return null
  const { words, filters, excluded } = await billboards.unread(addition, owner)
  if (words.length === 0 && filters.length === 0) return null
  const query = new URLSearchParams({ erro: 'leitura' })
  for (const word of words) query.append('palavra', word)
  for (const filter of filters) query.append('filtro', filter)
  for (const name of excluded) query.append('tirar', name)
  return query.toString()
}

/** `POST /sessoes/<id>/responder`: records the Cartaz's text and, when it
 * asks, redoes the Recomendação; back to the Session's page with what
 * happened (`?feito=`, `?nota=`) or why not (`?erro=`). Only a Dono, and
 * only a form of this site. */
export async function replyAction(
  request: ReplyCommand,
  owner: { readonly person: string } | null,
  id: string,
  billboards: Billboards,
  notes: Notes,
  origin: string | undefined,
): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const page = `/sessoes/${encodeURIComponent(id)}`
  const { text, addition, confirmed } = request.data
  // Only the header: nothing was marked.
  if (typeof text !== 'string' || !text.trim().includes('\n'))
    return destination(`${page}?erro=nada`)
  // An acrescentar with words the reading does not take stops here, before
  // anything is recorded, until the Dono sends it as it is (#272) or
  // applies the exclusion it read (`filtros`, #1411).
  const asked = await unreadQuery(
    confirmed === 'sim' || confirmed === 'filtros' ? null : addition,
    poster.person,
    billboards,
  )
  if (asked !== null) return destination(`${page}?${asked}`)
  // A form sends its line breaks as CRLF.
  const done = await billboards.answer(
    id,
    text.replaceAll('\r\n', '\n'),
    poster.person,
    { filters: confirmed === 'filtros' },
  )
  if (done.exitCode !== 0)
    return destination(`${page}?erro=${refusalOf(done, done.stage)}`)
  const feito: SessionNotice = done.output.regenerated ? 'regerada' : 'anotada'
  const token = notes.remember(done.output.note)
  // The version she answered: "Refeito" counts from it (#1092), also
  // when another Dono's reply made a version in between.
  const since = done.output.regenerated ? repliedVersion(text) : null
  return destination(
    `${page}?feito=${feito}${token ? `&nota=${token}` : ''}${
      since === null ? '' : `&desde=${since}`
    }`,
  )
}

// --- the app's -----------------------------------------------------------------

const appBillboards = () => billboardsFromEngine(appEngine())

/** One Session's page for the app, as the logged-in Dono `viewer` sees
 * it. */
async function withOpenSessionLinks(
  page: CartazPage,
  id: string,
  viewer: string,
  sessionLink: string | null,
  engine: ReturnType<typeof appEngine>,
): Promise<CartazPage> {
  // Every Dono among the Presentes votes and nominates as herself, not
  // only the one who opened it (#1076).
  const attends = page.session.attendees.some((p) => p.person === viewer)
  const tonight = page.billboard?.tonight
  const voted = tonight !== undefined && !tonight.waiting.includes(viewer)
  return {
    ...page,
    sessionLink,
    joinCode: sessionLink ? await joinCodeFor(id, engine) : null,
    voteLink: sessionLink && attends ? ownVotePath(sessionLink, viewer) : null,
    voted,
    nominateLink:
      sessionLink && attends ? ownNominatePath(sessionLink, viewer) : null,
  }
}

export async function appCartazPage(
  id: string,
  note: string | undefined,
  viewer: string,
): Promise<CartazPage | 'unknown' | null> {
  const engine = appEngine()
  // The phone's Votos still in flight land first (#1584).
  await settledWrites(id)
  const made = await cartazPage(
    id,
    note,
    sessionsFromEngine(engine, viewer),
    billboardsFromEngine(engine, viewer),
    appNotes(),
  )
  if (!made || made === 'unknown') return made
  const { APP_ORIGIN, AUTH_DATABASE_PATH } = serverEnv()
  const [deletion, visible, pairwise, wanted, sessionLink] = await Promise.all([
    made.session.attendees.some((person) => person.owner)
      ? engine.run(sessionDeletion(id), { owner: viewer })
      : null,
    engine.run(readVisiblePeople, { owner: viewer }),
    pairwiseWaiting(id, engine),
    made.billboard
      ? cartazWanted(
          engine,
          { person: viewer },
          made.billboard.household ?? null,
        )
      : Promise.resolve([]),
    made.session.open
      ? issueSessionLink(id, viewer, engine, AUTH_DATABASE_PATH, APP_ORIGIN)
      : Promise.resolve(null),
  ])
  const page: CartazPage = {
    ...made,
    pairwise,
    wanted,
    // The head links a Presente to her page only where it opens (#1090).
    personPages:
      visible.exitCode === 0 ? visible.output.map((p) => p.slug) : [],
    ...(deletion?.exitCode === 0 && { deletion: deletion.output }),
  }
  // A told Session is a record: only its own reactions, never the
  // Satisfação of now, which later Sessions change (#272). Contar and the
  // next Nova Sessão show that.
  if (!page.session.open) return page
  return withOpenSessionLinks(page, id, viewer, sessionLink, engine)
}

/** The public page of a Link da Sessão, for the app, as `viewer` (the
 * logged-in Dono's Pessoa, or null) opens it. */
export const appSessionLink = (
  search: SessionLinkSearch,
  viewer: string | null,
) =>
  resolveSessionLink(
    search,
    appLinkEngine(),
    serverEnv().AUTH_DATABASE_PATH,
    viewer,
  )

/** A link issued for a Session that closed since (#275), for the app. */
export const appClosedSessionLink = (search: SessionLinkSearch) =>
  closedSessionLink(search, appLinkEngine(), serverEnv().AUTH_DATABASE_PATH)

/** The group swipe's deck (#182), for the app, as `viewer` opens it. */
export const appVoteDeck = (
  search: SessionLinkSearch & { fora?: string | undefined },
  viewer: string | null,
) => voteDeck(search, appLinkEngine(), serverEnv().AUTH_DATABASE_PATH, viewer)

/** The swipe's tutorial done or skipped (#1341), for the app. */
export const appSwipeTutorialDone = (
  search: SessionLinkSearch,
  viewer: string | null,
) =>
  swipeTutorialDoneByLink(
    search,
    appLinkEngine(),
    serverEnv().AUTH_DATABASE_PATH,
    viewer,
  )

/** Her não saved at once (#1586), or its Desfazer, for the app. */
export const appVoteNo = (
  search: SessionLinkSearch,
  film: string,
  undo: boolean,
  viewer: string | null,
) =>
  (undo ? undoNoByLink : saveNoByLink)(
    search,
    film,
    appLinkEngine(),
    serverEnv().AUTH_DATABASE_PATH,
    viewer,
  )

/** Her next batch (#1586), after the redos queued before it, for the
 * app. */
export const appVoteBatch = (
  search: SessionLinkSearch,
  viewer: string | null,
) => voteBatch(search, appLinkEngine(), serverEnv().AUTH_DATABASE_PATH, viewer)

/** The group swipe's post (#182), for the app: the logged-in Dono, if
 * any, is who may vote as the opener (#376). */
export const serveVotes = async (request: VotesCommand) => {
  const { owner, origin } = await identity(request.http)
  return voteAction(
    request,
    appLinkEngine(),
    serverEnv().AUTH_DATABASE_PATH,
    origin,
    owner?.person ?? null,
  )
}

/** The reply's route for the app. */
export const serveReply = async (request: ReplyCommand, id: string) => {
  const { owner, origin } = await identity(request.http)
  return replyAction(request, owner, id, appBillboards(), appNotes(), origin)
}

// --- the Perguntas par a par's (#181) ---------------------------------------

/** The Perguntas par a par page of a Link da Sessão, for the app. */
export const appPairwisePage = (search: SessionLinkSearch) =>
  pairwisePage(search, appLinkEngine(), serverEnv().AUTH_DATABASE_PATH)

/** The route of a Presente's answer, for the app. */
export const servePairwiseAnswer = (request: PairwiseAnswerCommand) => {
  const { AUTH_DATABASE_PATH, APP_ORIGIN } = serverEnv()
  return pairwiseAnswerAction(
    request,
    appLinkEngine(),
    AUTH_DATABASE_PATH,
    APP_ORIGIN,
  )
}

/** The route of the Dono's decision on the answers, for the app. */
export const servePairwiseDecision = async (
  request: PairwiseDecisionCommand,
  id: string,
) => {
  const { owner, origin } = await identity(request.http)
  return pairwiseDecisionAction(request, owner, id, appEngine(), origin)
}
