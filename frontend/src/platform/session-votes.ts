import { sessionFilms } from './session-item'
import { attendeeSlugs } from './session-selection'
import { namedVotes, sharedVotingCards } from './session-view'
import {
  starterFirst,
  type NamedVotes,
  isSharedAction,
  type SharedTurn,
  type SharedVotingCard,
} from '@filmes/finder/session-view'
import type {
  PairwiseDecisionCommand,
  PhoneVotesCommand,
} from '#/content/session-mutations'
import type {
  GroupPickCommand,
  PairwiseAnswerCommand,
  VotesCommand,
  NominateCommand,
} from '#/content/session-link'
import {
  type Result,
  authorize,
  isResult,
  destination,
  rejected,
  failureOf,
  actingIdentity,
} from './form-post'
import {
  answerGroupPick,
  answerPairwise,
  decidePairwise,
  groupPickQuestion,
  MAX_GROUP_PICKS,
  pairwiseAnswers,
  pairwiseQuestions,
  type Engine,
  type FilmRef,
  type GroupChoice,
  type Outcome,
  type WaitingAnswers,
  ADDITION_FIELDS,
  billboardModel,
  castVotes,
  matchWaitsOn,
  nextDeck,
  personRatingOf,
  type SeenReaction,
  personRatingsOf,
  sharedTurnOf,
  votingDeckOf,
  readRequest,
  readSession,
  recommendSession,
  sessionRedoRequest,
  sessionVersions,
  shownFilms,
  sharedResponses,
  swipeTutorialDone,
  swipeTutorialSeen,
  undoNo,
  withAddition,
  type BillboardFilm,
  type BillboardPerson,
  type ErrorOutput,
  matchAmong,
  mostYes,
  nominateFilm,
  nominationCheck,
  answerSeenCheck,
  seenCheck,
  type SeenCheckPerson,
  openSessions,
  readPeople,
  type OpenSession,
  type CastVotes,
} from '@filmes/engine'
import {
  pairwisePath,
  sessionLinkSearch,
  type SessionLinkSearch,
  sessionLinkPath,
  votePath,
  type VoteNotice,
  type VoteRefusal,
  VOTE_BATCH_SIZE,
  sessionLinkHome,
} from '#/content/paths'
import { appLinkEngine, logEngineError, appEngine } from './engine'
import {
  cardsById,
  resolveSessionLink,
  type SessionLinkView,
  signedSessionLinkPath,
  type LinkPerson,
} from './session-link'
import { fromThisSite, serverEnv } from './server-env'
import { sessionOwner } from './push'
import { chipMoods } from '@filmes/finder/ask-lines'
import {
  YOUR_NOMINATION,
  type LinkNominateReply,
} from '#/content/catalog-search'
import { catalogSearch, type SearchAnswer, type Viewer } from './people'
import type { LinkSeenCheckCommand } from '#/content/form-fields'
import {
  seenCheckFilms,
  parseNominate,
  type NominateAnswer,
  type NominationSession,
} from '#/content/gallery-search'
import type { NominateFromGalleryCommand } from '#/content/gallery'

// The Perguntas par a par [pairwise questions] on the web (#181). A Presente, through the Link da Sessão, answers
// "qual dos dois você gostou mais?" one pair at a time (`/participar/perguntas`, posting to
// `/participar/perguntas/enviar`); the answers wait in the Session. On the Session's page, the Dono records them as
// taste or discards them (posting to `/sessoes/<id>/perguntas`): gosto permanente only after her yes.
//
// Before the pairs, a Presente with few Notas picks the groups of films most like her (#415), posting to
// `/participar/perguntas/grupos`; the pick waits with her answers and the Dono decides on both at once.
//
// Every answer revalidates the link (`resolveSessionLink`) with what the request carries, and takes the Session and
// the Presente from it, never from the form, and never as the opener (no viewer: her Perguntas are not the link's).
// The engine checks the pair is one it asks next. The app's engine is wired in `billboard.ts`, and here for the group
// pick. Server only.

/** A film of a pair, with its cover (#275), or null without one. The
 * title stays the Catálogo's, the one the Dono reads the answers by. */
export type PairFilm = FilmRef & { poster: string | null }

/** A group of films to pick (#415), each film with its cover. */
export type PickGroup = Omit<GroupChoice, 'films'> & {
  films: ReadonlyArray<PairFilm>
}

/** What `/participar/perguntas` shows: how many she answered, of how many,
 * and the next pair (null once all are answered). `groups`, when she has
 * groups to pick first, with how many she may pick. */
export type PairwisePage = {
  answered: number
  total: number
  pair: readonly [PairFilm, PairFilm] | null
  groups?: { max: number; choices: ReadonlyArray<PickGroup> }
}

/** The page for the Presente the link chose, or null without one. */
export async function pairwisePage(
  search: SessionLinkSearch,
  engine: Engine,
  database: string,
): Promise<PairwisePage | null> {
  const link = await resolveSessionLink(search, engine, database, null)
  if (!link?.selected) return null
  const request = { session: link.session, person: link.selected.person }
  const [asked, picks] = await Promise.all([
    engine.run(pairwiseQuestions(request)),
    engine.run(groupPickQuestion(request)),
  ])
  if (asked.exitCode !== 0 || picks.exitCode !== 0) {
    for (const failed of [asked, picks])
      if (failed.exitCode !== 0) logEngineError(failed)
    return null
  }
  const { answered, pairs } = asked.output
  const total = answered + pairs.length
  const next = pairs[0]
  const groups = picks.output ?? []
  const byId = await cardsById(engine, [
    ...(next ?? []).map((film) => film.id),
    ...groups.flatMap((group) => group.films.map((film) => film.id)),
  ])
  const withCover = (film: FilmRef): PairFilm => {
    const card = byId.get(film.id)
    return { ...film, poster: card?.poster ?? null }
  }
  return {
    answered,
    total,
    pair: next ? [withCover(next[0]), withCover(next[1])] : null,
    ...(groups.length > 0 && { groups: pickGroups(groups, withCover) }),
  }
}

/** The groups to pick, each film with its cover (#415). */
const pickGroups = (
  groups: ReadonlyArray<GroupChoice>,
  withCover: (film: FilmRef) => PairFilm,
): NonNullable<PairwisePage['groups']> => ({
  max: MAX_GROUP_PICKS,
  choices: groups.map((group) => ({
    ...group,
    films: group.films.map(withCover),
  })),
})

/** A Presente's answer posted through the link: the form, the Session,
 * the Presente and the page to go back to; or the Result when it cannot
 * be taken (403 from elsewhere, `/participar` when the link no longer
 * opens). The Session and the Presente come from the link, never from the
 * form. */
async function linkAnswer(
  request: PairwiseAnswerCommand | GroupPickCommand,
  engine: Engine,
  database: string,
  origin: string | undefined,
): Promise<Result | { session: string; person: string; back: string }> {
  if (!fromThisSite(request, origin)) return rejected('Origem recusada', 403)
  const form = request.data
  const search = sessionLinkSearch({
    sessao: form.session,
    chave: form.token,
    presente: form.person,
  })
  const link = await resolveSessionLink(search, engine, database, null)
  if (!link?.selected || !search.chave) return destination('/participar')
  const person = link.selected.person
  const back = pairwisePath(link.session, search.chave, person)
  return { session: link.session, person, back }
}

/** Back to the page once the engine kept the answer; with `erro=1` when
 * it did not (logged unless the answer was refused). */
function answered(done: Outcome<unknown>, back: string, kept = ''): Result {
  if (done.exitCode === 0) return destination(`${back}${kept}`)
  if (done.output.error.code !== 'invalid_usage') logEngineError(done)
  return destination(`${back}&erro=1`)
}

/** `POST /participar/perguntas/enviar`: keeps one answer and goes back to
 * the page, which shows the next pair; `erro=1` when it was not kept. A
 * link that no longer opens goes to `/participar`, which says so. Only a
 * form of this site. */
export async function pairwiseAnswerAction(
  request: PairwiseAnswerCommand,
  engine: Engine,
  database: string,
  origin: string | undefined,
): Promise<Result> {
  const post = await linkAnswer(request, engine, database, origin)
  if (isResult(post)) return post
  const { session, person, back } = post
  const form = request.data
  const [a, b] = [form.first, form.second]
  const choice = form.choice || null
  if (!a || !b) return destination(`${back}&erro=1`)
  return answered(
    await engine.run(
      answerPairwise({ session, person, films: [a, b], choice }),
    ),
    back,
  )
}

/** `POST /participar/perguntas/grupos`: keeps the groups she picked
 * (`grupo`, 1 to `MAX_GROUP_PICKS`), or none with `acao=nenhum`, and goes
 * back to the page, which shows the pairs, with `grupos=1` once groups
 * were kept; `erro=1` when it was not kept.
 * A link that no longer opens goes to `/participar`. Only a form of this
 * site. */
async function groupPickAction(
  request: GroupPickCommand,
  engine: Engine,
  database: string,
  origin: string | undefined,
): Promise<Result> {
  const post = await linkAnswer(request, engine, database, origin)
  if (isResult(post)) return post
  const { session, person, back } = post
  const form = request.data
  const none = form.action === 'nenhum'
  const groups = none ? [] : form.groups
  if (!none && groups.length === 0) return destination(`${back}&erro=1`)
  // Kept groups say so on the pairs (#1099); "Nenhum" kept nothing.
  return answered(
    await engine.run(answerGroupPick({ session, person, groups })),
    back,
    none ? '' : '&grupos=1',
  )
}

/** The answers that wait for the Dono, by Presente; none when the engine
 * could not read them (the reason is in the log). */
export async function pairwiseWaiting(
  session: string,
  engine: Engine,
): Promise<ReadonlyArray<WaitingAnswers>> {
  const read = await engine.run(pairwiseAnswers(session))
  if (read.exitCode === 0) return read.output
  logEngineError(read)
  return []
}

const DECISIONS = { gravar: true, descartar: false } as const

/** `POST /sessoes/<id>/perguntas`: the Dono records (`decisao=gravar`) or
 * discards a Presente's waiting answers; back to the Session's page with
 * what happened. Only a Dono, and only a form of this site. */
export async function pairwiseDecisionAction(
  request: PairwiseDecisionCommand,
  owner: { readonly person: string } | null,
  session: string,
  engine: Engine,
  origin: string | undefined,
): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const page = `/sessoes/${encodeURIComponent(session)}`
  const form = request.data
  const person = form.person
  const decision = form.decision
  if (!person || (decision !== 'gravar' && decision !== 'descartar'))
    return destination(`${page}?erro=indisponivel`)
  const record = DECISIONS[decision]
  const done = await engine.run(decidePairwise({ session, person, record }), {
    owner: poster.person,
  })
  if (done.exitCode !== 0) {
    logEngineError(done)
    return destination(`${page}?erro=indisponivel`)
  }
  return destination(
    `${page}?feito=${record ? 'perguntas-gravadas' : 'perguntas-descartadas'}`,
  )
}

/** The route of a Presente's group pick (#415), for the app. */
export const serveGroupPick = (request: GroupPickCommand) => {
  const { AUTH_DATABASE_PATH, APP_ORIGIN } = serverEnv()
  return groupPickAction(
    request,
    appLinkEngine(),
    AUTH_DATABASE_PATH,
    APP_ORIGIN,
  )
}

// The group swipe on the Link da Sessão (#182). A Presente votes yes or no on each film of the screen, or says she
// saw it and liked it or not (Vi e gostei / Vi e não gostei, #378), or, from a film's sheet, Nunca mais (#400: a no,
// and a film Veto on her at once); the deck's form posts it all to `/participar/votos`, with the films of her round
// (`deck`). She votes round after round until a match (#1529): each round is the engine's deck for her (`nextDeck`,
// the others' sins first), and a round with no sim deals her more films. A "vi" takes the film out like a no, and her
// taste waits for the Dono's yes (her own goes in at once). A no is a Trocar from that Presente: the Session is
// redone with the films that stay (`recommendSession` with `keep`, from the request the current version asked). Votos
// never touch taste. Her Já vi, mas reveria from the film sheet (`reveria`, #401) waits like a "vi", but the film
// stays. Server only. Each film of the deck carries its full sheet (#377): the public facts for anyone, and only the
// chosen Presente's own Evidence and Nota prevista; the Dono who opened the Session sees everyone's.
//
// Every post revalidates the link first (`resolveSessionLink`, with a Presente chosen; the opener only by her login,
// #376) and takes only a form of this site (`server-env.ts`). The Session is derived from the link, never from the
// form. Votos and the redo of one Session run one after another, so a redo always keeps the films of the screen that
// is current when it starts.

/** The full sheet of a film (#377), as the Cartaz's card has it: the
 * public facts, and the Evidence and Nota prevista of whoever looks only
 * (a Presente sees her own, the Dono everyone's). */
export type FilmSheet = Pick<
  BillboardFilm,
  | 'imdbUrl'
  | 'trailer'
  | 'watchProviders'
  | 'imdbRatingText'
  | 'votesText'
  | 'chips'
  | 'awards'
  | 'critics'
  | 'synopsis'
  | 'synopsisLanguage'
  | 'reasons'
  | 'lines'
  | 'withoutFact'
  | 'coverage'
  | 'predictedRatings'
  | 'cautiousBetReason'
>

/** The sheets of the Session's films, by id, and the Presentes they name
 * (whoever looks is "Você"): `viewer`'s own, or everyone's for the Dono.
 * None when the engine could not build them (the deck shows the public
 * card alone). */
export async function filmSheets(
  engine: Engine,
  session: string,
  /** A Presente's slug, or `all` for the Dono. */
  viewer: string,
): Promise<{
  people: BillboardPerson[]
  sheets: ReadonlyMap<string, FilmSheet>
  /** The Climas, for her Nada agradou? (#1586). */
  moods: readonly string[]
}> {
  const made = await engine.run(
    billboardModel(
      viewer === 'all' ? { session } : { session, viewers: [viewer] },
    ),
    viewer === 'all' ? {} : { owner: viewer },
  )
  if (made.exitCode !== 0) {
    logEngineError(made)
    return { people: [], sheets: new Map(), moods: [] }
  }
  const { attendees, films, moodChoices, panelSliders } = made.output
  return {
    people: attendees.filter((p) => viewer === 'all' || p.slug === viewer),
    sheets: new Map(films.map((film) => [film.id, sheetOf(film)])),
    // Conhecido and desconhecido are Painel steps, not Climas (#1647).
    moods: chipMoods(panelSliders, moodChoices),
  }
}

const sheetOf = (film: BillboardFilm): FilmSheet => ({
  imdbUrl: film.imdbUrl,
  ...(film.trailer !== undefined && { trailer: film.trailer }),
  ...(film.watchProviders !== undefined && {
    watchProviders: film.watchProviders,
  }),
  imdbRatingText: film.imdbRatingText,
  votesText: film.votesText,
  chips: film.chips,
  ...(film.awards !== undefined && { awards: film.awards }),
  ...(film.critics !== undefined && { critics: film.critics }),
  synopsis: film.synopsis,
  ...(film.synopsisLanguage !== undefined && {
    synopsisLanguage: film.synopsisLanguage,
  }),
  ...(film.reasons !== undefined && { reasons: film.reasons }),
  lines: film.lines,
  withoutFact: film.withoutFact,
  coverage: film.coverage,
  predictedRatings: film.predictedRatings,
  ...(film.cautiousBetReason !== undefined && {
    cautiousBetReason: film.cautiousBetReason,
  }),
})

/** A film of the deck: the link's, and its full sheet (null when the
 * engine could not build it). `match`: every other Presente said yes to
 * it, so her yes ends the voting (#1511). */
export type DeckFilm = SessionLinkView['films'][number] & {
  sheet: FilmSheet | null
  keepRating?: true
  namedVotes?: NamedVotes
  match?: true
}

/** What the deck shows the chosen Presente: the current version, the
 * films of its screen with her standing Voto on each (the deck asks for
 * the ones she has not voted on, and sends the rest again, since her
 * latest submission is the one that counts) and its full sheet, the
 * Presentes the sheets name, what her no took out, and, by title, the
 * films her last sim went to after they had left the screen (`stale`: an
 * older deck, while another Presente's no redid the Session; pass 4 F3). */
export type VoteDeck = Pick<SessionLinkView, 'version' | 'left'> & {
  films: DeckFilm[]
  /** Her next round (#1529, #1530): the engine's deck for her, the
   * others' sins first, then the films nobody voted on, the list's size;
   * empty once nothing is left for her now. */
  round: DeckFilm[]
  people: BillboardPerson[]
  stale?: string[]
  /** She has not finished nor skipped the swipe's tutorial yet (#1341):
   * the deck opens on it. */
  tutorial?: boolean
  /** Tonight's film is confirmed, by a match or a Dono (#1511): the Votos
   * closed, and the deck goes back to the link's list. */
  closed?: true
  /** The Climas her Nada agradou? offers (#1586). */
  moods?: readonly string[]
}

// A signed Link selects an attendee but does not authenticate her.
function priorRatings(
  engine: Engine,
  viewer: string | null,
  person: string,
  films: SessionLinkView['films'],
) {
  if (viewer !== person) return null
  return engine.run(
    personRatingsOf({ person, films: films.map((f) => f.id) }),
    { owner: person },
  )
}

export async function voteDeck(
  search: SessionLinkSearch & { fora?: string | undefined },
  engine: Engine,
  database: string,
  viewer: string | null,
): Promise<VoteDeck | null> {
  const link = await resolveSessionLink(search, engine, database, viewer)
  if (!link?.selected) return null
  // The Dono sees everyone's, as on the Cartaz (map #375).
  const [{ people, sheets, moods }, { waits, round }, ratings] =
    await Promise.all([
      filmSheets(
        engine,
        link.session,
        link.selected.owner ? 'all' : link.selected.person,
      ),
      turnOf(engine, link.session, link.selected.person),
      priorRatings(engine, viewer, link.selected.person, link.films),
    ])
  // Her own Indicação counts as her sim (#967): it is not offered back
  // to her, and her Votos send it as one.
  const films = link.films.map((film) => ({
    ...(ratings?.exitCode === 0 &&
      ratings.output[film.id] !== undefined && { keepRating: true as const }),
    ...film,
    mine: film.mine ?? (film.nomination?.yours ? ('yes' as const) : null),
    sheet: sheets.get(film.id) ?? null,
    ...(waits.has(film.id) && { match: true as const }),
  }))
  const byId = new Map(films.map((film) => [film.id, film]))
  const deck = {
    version: link.version,
    films,
    round: round.flatMap((id) => {
      const film = byId.get(id)
      return film && !film.mine ? [film] : []
    }),
    ...(link.tonight?.confirmed && { closed: true as const }),
    people,
    ...(moods.length > 0 && { moods }),
    left: link.left,
    ...((await tutorialDue(engine, link.selected.person)) && {
      tutorial: true,
    }),
  }
  const asked = search.fora?.split(',') ?? []
  if (asked.length === 0) return deck
  const onScreen = new Set(link.films.map((f) => f.id))
  const stale = await shownTitles(
    engine,
    link.session,
    (id) => asked.includes(id) && !onScreen.has(id),
  )
  return stale.length > 0 ? { ...deck, stale } : deck
}

/** The films whose match waits only on `person`'s yes (#1511), and her
 * next round's films (#1529); none when the Session does not read. */
async function turnOf(
  engine: Engine,
  session: string,
  person: string,
): Promise<{ waits: ReadonlySet<string>; round: readonly string[] }> {
  const read = await engine.run(readSession(session))
  if (read.exitCode !== 0) return { waits: new Set(), round: [] }
  const front = read.output.frontmatter
  return {
    waits: matchWaitsOn(front, person),
    round: nextDeck(front, person).map((film) => film.id),
  }
}

/** Whether the swipe's tutorial is still due for `person` (#1341). A
 * failed read shows none: it is a help, never a wall. */
async function tutorialDue(engine: Engine, person: string) {
  const seen = await engine.run(swipeTutorialSeen(person))
  if (seen.exitCode === 0) return seen.output === null
  logEngineError(seen)
  return false
}

/** Keeps that the link's chosen Presente finished or skipped the swipe's
 * tutorial (#1341), signed by herself when she is the logged-in Dono, else
 * by the Session's Dono (ADR 0005). False when the link does not open or
 * the write failed. */
export async function swipeTutorialDoneByLink(
  search: SessionLinkSearch,
  engine: Engine,
  database: string,
  viewer: string | null,
): Promise<boolean> {
  const link = await resolveSessionLink(search, engine, database, viewer)
  if (!link?.selected) return false
  const person = link.selected.person
  const by =
    person === viewer ? person : await sessionOwner(engine, link.session)
  const done = await engine.run(
    swipeTutorialDone({ person, ...(by !== undefined && { by }) }),
  )
  if (done.exitCode === 0) return true
  logEngineError(done)
  return false
}

/** The titles of the films some version of the Session showed that
 * `pick` takes, once each: only a film the Session showed is named. */
async function shownTitles(
  engine: Engine,
  session: string,
  pick: (id: string) => boolean,
): Promise<string[]> {
  const read = await engine.run(readSession(session))
  if (read.exitCode !== 0) return []
  const titles = new Map(
    sessionVersions(read.output.frontmatter)
      .flatMap(shownFilms)
      .filter((f) => pick(f.id))
      .map((f) => [f.id, f.title ?? f.id]),
  )
  return [...titles.values()]
}

/** One Session's Votos and redo at a time, in this process. */
const queues = new Map<string, Promise<unknown>>()

export function oneAtATime<A>(
  session: string,
  task: () => Promise<A>,
): Promise<A> {
  const run = (queues.get(session) ?? Promise.resolve()).then(task, task)
  const settled = run.catch(() => undefined)
  queues.set(session, settled)
  void settled.then(() => {
    if (queues.get(session) === settled) queues.delete(session)
  })
  return run
}

/** The posts of each Session still in flight in this process, from the
 * moment they arrive: the Cartaz waits for them (`settledWrites`). */
const held = new Map<string, Set<Promise<unknown>>>()

/** Holds `session` while `task` runs: a read of it waits for the task
 * (#1584: the same-phone hand-off does not wait for the save, so a
 * Cartaz read right after it would miss the Votos). */
export function holding<A>(session: string, task: () => Promise<A>) {
  const run = task()
  const settled = run.catch(() => undefined)
  const set = held.get(session) ?? new Set()
  set.add(settled)
  held.set(session, set)
  void settled.then(() => {
    set.delete(settled)
    if (set.size === 0 && held.get(session) === set) held.delete(session)
  })
  return run
}

/** Waits for the posts of `session` in flight now. */
export const settledWrites = async (session: string) => {
  const set = held.get(session)
  if (set) await Promise.all(set)
}

/** What a redo after the votes carries besides `keep` (#1586): the film
 * whose saved não she took back, and her Nada agradou? (the Climas and the
 * words of her request, read by the Leitura do pedido). */
type RedoExtras = {
  bringBack?: readonly string[]
  moods?: readonly string[]
  request?: string
}

/** The Sessão redone after the votes, with `keep` kept; false when the
 * engine could not redo it. */
async function redoKeeping(
  engine: Engine,
  session: string,
  keep: readonly string[],
  extras: RedoExtras = {},
): Promise<boolean> {
  // Named apart, so `Server-Timing` tells the two calls (#1084).
  const redoRequest = () => engine.run(sessionRedoRequest(session))
  const asked = await redoRequest()
  if (asked.exitCode !== 0) {
    logEngineError(asked)
    return false
  }
  const redoList = (request: Parameters<typeof recommendSession>[0]) =>
    engine.run(recommendSession(request))
  const chosen = {
    ...asked.output,
    ...(extras.moods?.length && { moods: [...extras.moods] }),
  }
  const redone = await redoList({
    ...(await withRequest(engine, chosen, extras.request)),
    keep: [keep.join(',')],
    ...(extras.bringBack?.length && { bringBack: [...extras.bringBack] }),
  })
  if (redone.exitCode !== 0) logEngineError(redone)
  return redone.exitCode === 0
}

/** `asked` with the words of her request, as the Cartaz's acrescentar
 * reads them (#549): a reading that fails leaves it as it was. */
async function withRequest<R extends Parameters<typeof withAddition>[0]>(
  engine: Engine,
  asked: R,
  words: string | undefined,
) {
  if (!words?.trim()) return asked
  const readWords = () =>
    engine.run(readRequest({ text: words, fields: ADDITION_FIELDS }))
  const read = await readWords()
  if (read.exitCode !== 0) {
    logEngineError(read)
    return asked
  }
  return withAddition(asked, read.output.request)
}

/** Her Nada agradou? in a deck's form (#1586): the Climas and the words
 * she asked for, or null when she asked nothing. */
function requestOf(
  form: Pick<VotesCommand['data'], 'moods' | 'request'>,
): RedoExtras | null {
  const moods = form.moods
  const words = form.request
  const request = typeof words === 'string' ? words.trim() : ''
  if (moods.length === 0 && request === '') return null
  return {
    ...(moods.length > 0 && { moods }),
    ...(request !== '' && { request }),
  }
}

/** What a não saved at once, or its Desfazer, answers (#1586). */
export type NoAnswer =
  | { ok: true; replacements: readonly string[] }
  | { ok: false; closed: boolean }

/** Her não on `film`, saved the moment she taps it (#1586): her Trocado
 * at once, and the Session redone in the background with what stays. */
export async function saveNoByLink(
  search: SessionLinkSearch,
  film: string,
  engine: Engine,
  database: string,
  viewer: string | null,
): Promise<NoAnswer> {
  const session = search.sessao ?? ''
  const cast = await oneAtATime(session, async () => {
    const link = await resolveSessionLink(search, engine, database, viewer)
    if (!link?.selected) return null
    return engine.run(
      castVotes({
        session: link.session,
        person: link.selected.person,
        version: link.version,
        votes: [{ film, vote: 'no' }],
      }),
    )
  })
  if (cast === null) return { ok: false, closed: false }
  if (cast.exitCode !== 0) return refused(cast)
  if (cast.output.regenerate) queueRedo(engine, session, cast.output.keep, {})
  return { ok: true, replacements: [] }
}

/** Desfazer on a não she saved (#1586): it is no longer her Trocado, and a
 * film a redo already took out comes back in the background. */
export async function undoNoByLink(
  search: SessionLinkSearch,
  film: string,
  engine: Engine,
  database: string,
  viewer: string | null,
): Promise<NoAnswer> {
  const session = search.sessao ?? ''
  const undone = await oneAtATime(session, async () => {
    const link = await resolveSessionLink(search, engine, database, viewer)
    if (!link?.selected) return null
    return engine.run(
      undoNo({ session: link.session, person: link.selected.person, film }),
    )
  })
  if (undone === null) return { ok: false, closed: false }
  if (undone.exitCode !== 0) return refused(undone)
  const { keep, regenerate, bringBack, replacements } = undone.output
  if (regenerate) queueRedo(engine, session, keep, { bringBack })
  return { ok: true, replacements }
}

/** A não or a Desfazer the engine refused: closed once tonight's film is
 * confirmed, else logged. */
function refused(outcome: { output: ErrorOutput }): NoAnswer {
  const closed = outcome.output.error.reason === 'votes_closed'
  if (!closed) logEngineError(outcome)
  return { ok: false, closed }
}

/** The redo after a não saved or taken back, queued and not waited for:
 * the next deck waits for it in the queue, and the Cartaz through
 * `holding`. */
function queueRedo(
  engine: Engine,
  session: string,
  keep: readonly string[],
  extras: RedoExtras,
) {
  void holding(session, () =>
    oneAtATime(session, () => redoKeeping(engine, session, keep, extras)),
  )
}

/** A Voto the phone or the TV sent the moment she tapped it (#2172): cast
 * in the Session's queue, and the Session redone with what stays when a
 * film left, as the same-phone swipe does. */
export function voteNow(
  engine: Engine,
  session: string,
  cast: () => Promise<Outcome<CastVotes>>,
): Promise<Outcome<CastVotes>> {
  return holding(session, () =>
    oneAtATime(session, async () => {
      const done = await cast()
      if (done.exitCode === 0 && done.output.regenerate)
        await redoKeeping(engine, session, done.output.keep)
      return done
    }),
  )
}

/** Her next batch (#1586): her deck once every redo queued before it
 * ran, so it reads the list her nãos rebuilt. */
export function voteBatch(
  search: SessionLinkSearch,
  engine: Engine,
  database: string,
  viewer: string | null,
): Promise<VoteDeck | null> {
  return oneAtATime(search.sessao ?? '', () =>
    voteDeck(search, engine, database, viewer),
  )
}

// Only responses from the new controls propose ratings. Old drafts and
// submissions keep the two-way reactions they originally recorded.
const gestures = (
  films: readonly string[],
  reaction: SeenReaction,
  rated = true,
) => films.map((film) => ({ film, reaction, rated }))

/** `POST /participar/votos?sessao=…&chave=…&presente=…`: records the
 * chosen Presente's Votos, redoes the Session if a film left or the order
 * changed, and returns to the deck with what happened. `viewer` is the
 * logged-in Dono's Pessoa, or null: only she votes as the opener (#376). */
export async function voteAction(
  request: VotesCommand,
  engine: Engine,
  database: string,
  origin: string | undefined,
  viewer: string | null,
): Promise<Result> {
  if (!fromThisSite(request, origin)) return rejected('Origem recusada', 403)
  const { search } = request
  const back = () =>
    destination(
      search.sessao && search.chave
        ? sessionLinkPath(search.sessao, search.chave, search.presente)
        : '/participar',
    )
  const form = request.data
  return oneAtATime(search.sessao ?? '', async () => {
    const link = await resolveSessionLink(search, engine, database, viewer)
    if (!link?.selected) return back()
    const onScreen = new Set(link.films.map((f) => f.id))
    // A sim on a film that already left: the engine skips it, and the
    // deck says so.
    const stale = form.yes.filter((film) => !onScreen.has(film))
    const deck = (outcome: { feito?: VoteNotice; erro?: VoteRefusal }) =>
      destination(
        votePath(
          'votar',
          search,
          stale.length > 0 && outcome.feito
            ? { ...outcome, fora: stale.slice(0, 10).join(',') }
            : outcome,
        ),
      )
    const votes = [
      ...form.yes.map((film) => ({ film, vote: 'yes' as const })),
      ...form.no.map((film) => ({ film, vote: 'no' as const })),
    ]
    const seen = [
      ...gestures(form.love, 'love'),
      ...gestures(form.ratedLike, 'like'),
      ...gestures(form.ratedDislike, 'dislike'),
      ...gestures(form.hate, 'hate'),
      ...gestures(form.liked, 'like', false),
      ...gestures(form.disliked, 'dislike', false),
    ]
    const cast = await engine.run(
      castVotes({
        session: link.session,
        person: link.selected.person,
        version: Number(form.version) || link.version,
        votes,
        seen,
        never: form.never,
        rewatch: form.rewatch,
        deck: form.deck,
      }),
    )
    // Hoje é este closed the Votos (#398): the link's film list says so.
    if (cast.exitCode !== 0 && cast.output.error.reason === 'votes_closed')
      return back()
    if (cast.exitCode !== 0) {
      logEngineError(cast)
      return deck({ erro: failureOf(cast) })
    }
    // The match (#1511): the Votos closed on tonight's film, and the
    // link's list says "Deu match". A no in the same envio still redoes.
    if (cast.output.match !== null) {
      if (cast.output.regenerate)
        await redoKeeping(engine, link.session, cast.output.keep)
      return back()
    }
    // Her round had no sim (#1529): more films, in the same turn. Only a
    // deck that says its round asks.
    const more = form.deck.length > 0 && !cast.output.turnDone
    const done = (feito: VoteNotice) => deck({ feito: more ? 'mais' : feito })
    // Her Nada agradou? (#1586): the list redone with what she asked for.
    const asked = requestOf(form)
    if (asked !== null)
      return (await redoKeeping(engine, link.session, cast.output.keep, asked))
        ? deck({ feito: 'pedido' })
        : deck({ erro: 'regerar' })
    if (!cast.output.regenerate) return done('votado')
    if (!(await redoKeeping(engine, link.session, cast.output.keep)))
      return deck({ erro: 'regerar' })
    return done(cast.output.dropped.length > 0 ? 'regerada' : 'atualizada')
  })
}

// The same-phone swipe (#1482, #1530): the Session's Votar opens it over the Cartaz, and the Dono's phone goes around
// the sofa, one Presente at a time (`ui/phone-turns.ts` keeps the turns). The voting loops until a match (#1529):
// each turn is the engine's deck for that Presente (`nextDeck`: the others' sins first, then the films nobody voted
// on, the list's size), and the phone asks for the next one after each turn's post (`phoneDeal`). Each turn posts
// that Presente's Votos to `/sessoes/<id>/escolher`, as the Link da Sessão's swipe does (`castVotes`, signed by the
// Session's Dono, ADR 0005): a não is her Trocado and the Session is redone with the films that stay. Server only.
//
// The cards and sheets are the Dono's on the link (`resolveSessionLink`, her own address, signed here), and the
// Presentes take turns in order, the logged-in Dono first.

/** A film of a turn: the link's, its sheet, and who said yes to it. */
export type PhoneFilm = DeckFilm &
  Partial<SharedVotingCard> & { yes: readonly string[] }

/** What the phone asks for after a turn: whose turn came before
 * (`after`, null at the start), whether she goes again (her turn had no
 * sim, #1529), who is away tonight (she votes by the Link), and whether
 * her deck is a batch of 5 (#1586). */
export type DealAsk = {
  starter?: string
  after: string | null
  again: boolean
  away: readonly string[]
  batch?: boolean
}

/** The next turn of the phone. `person` and `films`: whose turn and her
 * deck. Without a deck for anyone here, `match` is a film everyone here
 * said yes to (once someone is away), else `most`, the film with the most
 * sins here, once the films ran out (null with no sim). `tonight`: the
 * film is already confirmed (a match on the Link, a Dono). */
export type PhoneDeal = {
  shared?: SharedTurn
  people: BillboardPerson[]
  /** The Climas her Nada agradou? offers (#1586). */
  moods?: readonly string[]
  turns: LinkPerson[]
  person: string | null
  films: PhoneFilm[]
  match: PhoneFilm | null
  most: PhoneFilm | null
  tonight: PhoneFilm | null
}

/** The Dono's link of `session`, revalidated; null when she is not among
 * its Presentes, the Session is closed or the key is missing. */
async function ownerLink(
  session: string,
  owner: string,
  engine: Engine,
  database: string,
): Promise<SessionLinkView | null> {
  const path = signedSessionLinkPath(session, owner, database)
  if (path === null) return null
  const search = sessionLinkSearch(
    Object.fromEntries(new URL(path, 'http://link').searchParams),
  )
  const link = await resolveSessionLink(search, engine, database, owner)
  return link?.selected?.person === owner ? link : null
}

/** Who may take the next turn, in turn order from `ask`: after `after`
 * (from her on with `again`), around the sofa, skipping who is away. */
function turnOrder(turns: readonly string[], ask: DealAsk): string[] {
  const away = new Set(ask.away)
  const at = ask.after === null ? -1 : turns.indexOf(ask.after)
  const from = ask.again && at !== -1 ? at : at + 1
  return [...turns.slice(from), ...turns.slice(0, from)].filter(
    (p) => !away.has(p),
  )
}

/** A film of the phone's decks: its card on the Link da Sessão (a bare
 * one for a film the Link has no card for), its sheet and who said sim. */
const phoneFilmOf =
  (
    cards: ReadonlyMap<string, SessionLinkView['films'][number]>,
    sheets: ReadonlyMap<string, FilmSheet>,
    groups: ((film: string) => NamedVotes) | null,
  ) =>
  (
    film: { id: string; title?: string | null },
    yes: readonly string[] = [],
  ): PhoneFilm => ({
    ...(cards.get(film.id) ?? {
      position: 0,
      id: film.id,
      title: film.title ?? film.id,
      new: false,
      card: null,
      mine: null,
    }),
    sheet: sheets.get(film.id) ?? null,
    ...(groups && { namedVotes: groups(film.id) }),
    yes,
  })

function phoneResponses(
  link: SessionLinkView,
  ask: DealAsk,
  front: Parameters<typeof sharedResponses>[0],
) {
  if (
    ask.away.length ||
    link.attendees.length < 2 ||
    !link.attendees.some((p) => p.person === ask.starter)
  )
    return undefined
  return sharedResponses(front)
}

async function phoneCardsWithExtras(
  engine: Engine,
  front: Parameters<typeof votingDeckOf>[0],
  link: SessionLinkView,
  deck: readonly { id: string }[],
) {
  const cards = new Map(link.films.map((film) => [film.id, film]))
  const missing = new Set(
    deck.filter((card) => !cards.has(card.id)).map((card) => card.id),
  )
  if (missing.size) {
    const details = await cardsById(engine, [...missing])
    for (const film of votingDeckOf(front)) {
      if (!missing.has(film.id)) continue
      const card = details.get(film.id) ?? null
      cards.set(film.id, {
        ...film,
        title: card?.title ?? film.title ?? film.id,
        card,
        new: false,
        mine: null,
      })
    }
  }
  return cards
}

// The web adds the link's full card and sheet beside the shared projection.
async function phoneSharedCards(
  engine: Engine,
  front: Parameters<typeof nextDeck>[0],
  link: SessionLinkView,
  ask: DealAsk,
  sheets: ReadonlyMap<string, FilmSheet>,
) {
  const shared = sharedTurnOf(front)
  const responses = phoneResponses(link, ask, front)
  const { deck } = await sharedVotingCards(
    engine,
    link.attendees,
    responses,
    shared,
    link.tonight?.confirmed ? link.tonight.film : undefined,
  )
  const cards = await phoneCardsWithExtras(engine, front, link, deck)
  const asFilm = phoneFilmOf(
    cards,
    sheets,
    !shared && responses
      ? (id) => namedVotes(link.attendees, responses[id])
      : null,
  )
  const yes = new Map(
    shared
      ? nextDeck(front, shared.person, Number.MAX_SAFE_INTEGER).map(
          (f) => [f.id, f.yes] as const,
        )
      : [],
  )
  const films = deck.map((card) => ({
    ...asFilm(card, yes.get(card.id)),
    ...card,
    title:
      card.title === card.id
        ? (cards.get(card.id)?.title ?? card.title)
        : card.title,
  }))
  return { shared, films, asFilm, cards }
}

async function sharedForOwner(
  engine: Engine,
  owner: string,
  shared: SharedTurn,
): Promise<SharedTurn> {
  const film = shared.films[shared.at]
  if (!film || shared.person !== owner || shared.handoff || shared.choosing)
    return shared
  const rating = await engine.run(personRatingOf({ person: owner, film }))
  return rating.exitCode === 0 && rating.output
    ? { ...shared, keepRating: true }
    : shared
}

type PhoneCards = Awaited<ReturnType<typeof phoneSharedCards>>

async function nextPhoneTurn(
  engine: Engine,
  owner: string,
  ask: DealAsk,
  front: Parameters<typeof nextDeck>[0],
  {
    link,
    turns,
    cards,
    asFilm,
  }: PhoneCards & { link: SessionLinkView; turns: PhoneDeal['turns'] },
) {
  const order = turnOrder(
    turns.map((p) => p.person),
    ask,
  )
  for (const person of order) {
    const size = ask.batch ? VOTE_BATCH_SIZE : undefined
    const deck = nextDeck(front, person, size).filter((f) => cards.has(f.id))
    if (deck.length > 0) {
      const ratings = await priorRatings(engine, owner, person, link.films)
      return {
        person,
        films: deck.map((f) => ({
          ...asFilm(f, f.yes),
          ...(ratings?.exitCode === 0 &&
            ratings.output[f.id] !== undefined && {
              keepRating: true as const,
            }),
        })),
      }
    }
  }
  return null
}

/** The next turn of the open `session` on the phone of `owner`, a Dono
 * among its Presentes; null when the Session does not open for her. */
export async function phoneDeal(
  session: string,
  owner: string,
  ask: DealAsk,
  engine: Engine,
  database: string,
): Promise<PhoneDeal | null> {
  const [link, read] = await Promise.all([
    ownerLink(session, owner, engine, database),
    engine.run(readSession(session)),
  ])
  if (!link || read.exitCode !== 0) return null
  const front = read.output.frontmatter
  const { people, sheets, moods } = await filmSheets(engine, session, 'all')
  const deck = await phoneSharedCards(engine, front, link, ask, sheets)
  const { shared, films, asFilm } = deck
  const turns = starterFirst(link.attendees, ask.starter ?? owner)
  const base = {
    people,
    moods,
    turns,
    person: null,
    films: [],
    match: null,
    most: null,
  }
  if (link.tonight?.confirmed)
    return {
      ...base,
      turns: link.attendees,
      tonight:
        films[0] ??
        asFilm({ id: link.tonight.film, title: link.tonight.title }),
    }
  if (shared)
    return {
      ...base,
      shared: await sharedForOwner(engine, owner, shared),
      person: shared.person,
      films,
      tonight: null,
    }
  const next = await nextPhoneTurn(engine, owner, ask, front, {
    ...deck,
    link,
    turns,
  })
  if (next) return { ...base, tonight: null, ...next }
  const away = new Set(ask.away)
  const here = turns.map((p) => p.person).filter((p) => !away.has(p))
  const match = matchAmong(front, here)
  if (match !== undefined)
    return { ...base, tonight: null, match: asFilm({ id: match }) }
  const most = mostYes(front, here)
  return { ...base, tonight: null, most: most ? asFilm(most) : null }
}

function ballotOf(form: PhoneVotesCommand['data']) {
  const want = new Set(form.want)
  const willing = new Set(form.willing)
  const rated = new Set(form.rated?.split(','))
  return {
    votes: [
      ...form.yes.map((film) => ({
        film,
        ...(want.has(film)
          ? { response: 'want' as const }
          : willing.has(film)
            ? { response: 'willing' as const }
            : {}),
        vote: 'yes' as const,
      })),
      ...form.no.map((film) => ({
        film,
        vote: 'no' as const,
      })),
    ],
    seen: [
      ...gestures(form.love, 'love'),
      ...gestures(form.hate, 'hate'),
      ...form.like.map((film) => ({
        film,
        reaction: 'like' as const,
        rated: rated.has(film),
      })),
      ...form.dislike.map((film) => ({
        film,
        reaction: 'dislike' as const,
        rated: rated.has(film),
      })),
    ],
    never: form.never,
    rewatch: form.rewatch,
    deck: form.deck,
  }
}

/** `POST /sessoes/<id>/escolher`: one Presente's turn on the Dono's
 * phone. The form names her (`presente`) and carries her answers as the
 * link's deck does (`sim`, `nao`, `gostei`, `naogostei`, `nuncamais`,
 * `reveria`), and the films she was dealt (`deck`); the Session is redone when a film left.
 * A não comes alone the moment she taps it (#1586), its Desfazer as
 * `desfazer`, and her Nada agradou? as `pedir-clima` and `pedido`. 204 when kept, 409
 * once the Votos closed, 404 for a Presente or a Session the Dono's phone
 * does not reach. Only a Dono among the Presentes, and only a form of
 * this site. */
export async function phoneVoteAction(
  request: PhoneVotesCommand,
  owner: { readonly person: string } | null,
  session: string,
  engine: Engine,
  database: string,
  origin: string | undefined,
): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const form = request.data
  const person = form.person
  return oneAtATime(session, async () => {
    const link = await ownerLink(session, poster.person, engine, database)
    if (
      typeof person !== 'string' ||
      !link?.attendees.some((p) => p.person === person)
    )
      return answer(404)
    // Desfazer on a não saved at once (#1586).
    const shared = form.shared
    if (shared && !isSharedAction(shared)) return answer(400)
    const undone = form.undo
    if (typeof undone === 'string') {
      const out = await engine.run(undoNo({ session, person, film: undone }))
      if (out.exitCode !== 0) {
        if (out.output.error.reason === 'votes_closed') return answer(409)
        logEngineError(out)
        return answer(500)
      }
      if (out.output.regenerate)
        await redoKeeping(engine, session, out.output.keep, {
          bringBack: out.output.bringBack,
        })
      return answer(204)
    }
    const cast = await engine.run(
      castVotes({
        session,
        person,
        version: link.version,
        ...ballotOf(form),
        ...(isSharedAction(shared) && { shared }),
      }),
    )
    if (cast.exitCode !== 0) {
      if (cast.output.error.reason === 'votes_closed') return answer(409)
      logEngineError(cast)
      return answer(500)
    }
    // Her Nada agradou? (#1586): the list redone with what she asked for.
    const asked = requestOf(form)
    if (asked !== null || cast.output.regenerate)
      await redoKeeping(engine, session, cast.output.keep, asked ?? {})
    return answer(204)
  })
}

const answer = (status: number) => ({ status })

// --- the app's -----------------------------------------------------------------

/** `phoneDeal` for the app. */
export const appPhoneDeal = (session: string, owner: string, ask: DealAsk) =>
  phoneDeal(session, owner, ask, appEngine(), serverEnv().AUTH_DATABASE_PATH)

/** The route of a turn's Votos, for the app. */
export const servePhoneVotes = (request: PhoneVotesCommand, id: string) =>
  // Held from the moment it arrives: the hand-off does not wait for it,
  // and a Cartaz read meanwhile waits instead (#1584).
  holding(id, async () => {
    const { owner, origin } = await actingIdentity(request.http)
    return phoneVoteAction(
      request,
      owner,
      id,
      appEngine(),
      serverEnv().AUTH_DATABASE_PATH,
      origin,
    )
  })

// The Indicação on the Link da Sessão (#506): any Presente, the Dono too (by her login, from her Cartaz), searches
// the Catálogo and nominates a film. The engine redoes the Session with it after the films of the screen
// (`nominateFilm`), or refuses it with the reason, which the page shows. Before that, the search marks the films that
// would not enter and why (`nominationCheck`, #1077). One Session's Votos, nominations and redos run one at a time.
// The page's script posts asking for JSON and stays on the page with the refusal; the plain form follows redirects.
//
// Every post revalidates the link (`resolveSessionLink`) and takes the Session and the Presente from it, never from
// the form, and only takes a form of this site. Server only.

/** The film search of the page, for a link that still opens with a
 * Presente chosen; null with no search or no such link. */
async function nominateAnswer(
  search: Record<string, unknown> & { buscar?: string | undefined },
  engine: Engine,
  database: string,
  viewer: string | null,
): Promise<SearchAnswer | null> {
  if (search.buscar === undefined) return null
  const link = await resolveSessionLink(
    sessionLinkSearch(search),
    engine,
    database,
    viewer,
  )
  if (!link?.selected) return null
  return catalogSearch(engine.run, search.buscar, 'titles')
}

/** Film → why it would not enter if `person` nominated it for
 * `session` (#1077): "Veto de Iara a terror". Empty when the engine
 * fails: the nomination itself still says. */
async function nominationRefusals(
  engine: Engine,
  session: string,
  person: string,
  films: readonly string[],
  owner?: string,
): Promise<Record<string, string>> {
  if (films.length === 0) return {}
  const checked = await engine.run(
    nominationCheck({ session, person, films }),
    owner === undefined ? undefined : { owner },
  )
  if (checked.exitCode !== 0) {
    logEngineError(checked)
    return {}
  }
  return Object.fromEntries(checked.output.refusals.map((r) => [r.id, r.why]))
}

/** The page's check of the films its search found, for a link that still
 * opens with a Presente chosen. */
async function nominateCheckAnswer(
  search: Record<string, unknown>,
  films: readonly string[],
  engine: Engine,
  database: string,
  viewer: string | null,
): Promise<Record<string, string>> {
  const link = await resolveSessionLink(
    sessionLinkSearch(search),
    engine,
    database,
    viewer,
  )
  if (!link?.selected) return {}
  const refusals = await nominationRefusals(
    engine,
    link.session,
    link.selected.person,
    films,
  )
  // Her own Indicação is already in: it offers no Indicar (#1298).
  const asked = new Set(films)
  const yours = link.films.filter((f) => f.nomination?.yours && asked.has(f.id))
  return {
    ...refusals,
    ...Object.fromEntries(yours.map((f) => [f.id, YOUR_NOMINATION])),
  }
}

/** `POST /participar/indicar/enviar`: nominates the form's `filme` for
 * the chosen Presente, and goes to the link's film list; back to the page
 * with `recusa` (the engine's reason) when the film does not pass, or
 * `erro=1` when it failed. A link that no longer opens goes to
 * `/participar`. */
async function nominateAction(
  request: NominateCommand,
  engine: Engine,
  database: string,
  origin: string | undefined,
  viewer: string | null,
) {
  if (!fromThisSite(request, origin)) return rejected('Origem recusada', 403)
  const { session, token, person, film: chosen } = request.data
  const search = sessionLinkSearch({
    sessao: session?.trim() || undefined,
    chave: token?.trim() || undefined,
    presente: person?.trim() || undefined,
  })
  const film = chosen?.trim()
  const answer = (value: LinkNominateReply) => ({ value })
  return oneAtATime(search.sessao ?? '', async () => {
    const link = await resolveSessionLink(search, engine, database, viewer)
    if (!link?.selected || !search.chave) return answer({ next: '/participar' })
    const { person } = link.selected
    if (!film || !/^tt\d+$/.test(film)) return answer({ error: true })
    const done = await engine.run(
      nominateFilm({ session: link.session, person, film }),
    )
    // The film list says it went in (#935).
    if (done.exitCode === 0) {
      const next = `${sessionLinkPath(link.session, search.chave, person)}&indicado=${film}`
      return answer({ next })
    }
    const { reason, message } = done.output.error
    if (reason === 'nomination_refused') return answer({ refused: message })
    logEngineError(done)
    return answer({ error: true })
  })
}

/** The page's film search, for the app. */
export const appNominateAnswer = (
  search: Record<string, unknown> & { buscar?: string | undefined },
  viewer: string | null,
) => nominateAnswer(search, appEngine(), serverEnv().AUTH_DATABASE_PATH, viewer)

/** The page's check, for the app. */
export const appNominateCheck = (
  search: Record<string, unknown>,
  films: readonly string[],
  viewer: string | null,
) =>
  nominateCheckAnswer(
    search,
    films,
    appEngine(),
    serverEnv().AUTH_DATABASE_PATH,
    viewer,
  )

/** The Indicação's route, for the app. */
export const serveNominate = async (request: NominateCommand) => {
  const { owner, origin } = await actingIdentity(request.http)
  return nominateAction(
    request,
    appEngine(),
    serverEnv().AUTH_DATABASE_PATH,
    origin,
    owner?.person ?? null,
  )
}

// Quem já viu? on the web (#543). For a Presente with fewer Notas than the
// minimum, the Link da Sessão shows the films most likely to reach its
// list (`seenCheck`), and she marks her own with a Nota each (#1542),
// posting to
// `/participar/vistos`; they are recorded at once, as she speaks for
// herself (like her Nunca mais). "Pronto" records them (`answerSeenCheck`)
// and the Session is redone with the Mantidos. The Cartaz has no grid
// (#1509): the swipe's Vi e gostei and Vi e não gostei say who saw what. The link's post takes the Session and the Presente from the
// link, never from the form. Server only.

/** The Quem já viu? of Session `id`, by Presente; none when no one is
 * below the minimum, the Session is told, or the engine failed (logged). */
export async function sessionSeenCheck(
  id: string,
  engine: Engine,
): Promise<ReadonlyArray<SeenCheckPerson>> {
  const check = await engine.run(seenCheck(id))
  if (check.exitCode === 0) return check.output.people
  logEngineError(check)
  return []
}

/** The Quem já viu? of the Presente the link chose, or null without one,
 * or when she is not below the minimum. */
export async function linkSeenCheck(
  search: SessionLinkSearch,
  engine: Engine,
  database: string,
): Promise<SeenCheckPerson | null> {
  const link = await resolveSessionLink(search, engine, database, null)
  return link ? seenCheckOfLink(link, engine) : null
}

/** `linkSeenCheck` of a link already resolved (`resolveSessionLink`), so
 * the link's page resolves it once (#1041). */
async function seenCheckOfLink(
  link: Pick<SessionLinkView, 'session' | 'selected' | 'films'>,
  engine: Engine,
): Promise<SeenCheckPerson | null> {
  if (!link.selected) return null
  const person = link.selected.person
  const people = await sessionSeenCheck(link.session, engine)
  const own = people.find((p) => p.person === person)
  if (!own) return null
  // A film she already voted on, or her own Indicação, is not asked again:
  // her Voto said what she thinks of it (#967).
  const answered = new Set(
    link.films
      .filter((f) => f.mine !== null || f.nomination?.yours)
      .map((f) => f.id),
  )
  return withoutFilms(own, answered)
}

/** `person` without the films of `answered`: a saga cover keeps the films
 * of it still in her grid, and needs 2 of them (#1491). */
function withoutFilms(
  person: SeenCheckPerson,
  answered: ReadonlySet<string>,
): SeenCheckPerson {
  return {
    ...person,
    films: person.films.filter((f) => !answered.has(f.id)),
    sagas: person.sagas.flatMap((saga) => {
      const listed = saga.listed.filter((id) => !answered.has(id))
      return listed.length < 2 ? [] : [{ ...saga, listed }]
    }),
  }
}

/** `POST /participar/vistos`: the Presente the link chose records what she
 * marked and the Session is redone; back to her film list with
 * `vistos=feito` and `saiu`, how many of them were on the list, or `vistos=erro` when it was not kept. A link that no
 * longer opens goes to `/participar`. Only a form of this site. */
export async function linkSeenCheckAction(
  request: LinkSeenCheckCommand,
  engine: Engine,
  database: string,
  origin: string | undefined,
): Promise<Result> {
  if (!fromThisSite(request, origin)) return rejected('Origem recusada', 403)
  const form = request.data
  const search = sessionLinkSearch({
    sessao: form.session,
    chave: form.token,
    presente: form.person,
  })
  const link = await resolveSessionLink(search, engine, database, null)
  const home = sessionLinkHome(search)
  if (!link?.selected || !home) return destination('/participar')
  const films = seenCheckFilms(form)
  if (films.length === 0) return destination(`${home}&vistos=feito`)
  const done = await engine.run(
    answerSeenCheck({
      session: link.session,
      person: link.selected.person,
      films,
    }),
  )
  // What left the list (#1226): her marked films that were on it.
  const onList = new Set(link.films.map((f) => f.id))
  const left = films.filter((f) => onList.has(f.film)).length
  if (done.exitCode === 0)
    return destination(`${home}&vistos=feito&saiu=${left}`)
  if (done.output.error.code !== 'invalid_usage') logEngineError(done)
  return destination(`${home}&vistos=erro`)
}

// --- the app's -----------------------------------------------------------------

/** The Quem já viu? of the Presente the link chose, for the app. */
/** `seenCheckOfLink` for the app. */
export const appSeenCheckOfLink = (link: SessionLinkView) =>
  seenCheckOfLink(link, appEngine())

/** The route of a Presente's own marks on the link, for the app. */
export const serveLinkSeenCheck = (request: LinkSeenCheckCommand) => {
  const { AUTH_DATABASE_PATH, APP_ORIGIN } = serverEnv()
  return linkSeenCheckAction(
    request,
    appEngine(),
    AUTH_DATABASE_PATH,
    APP_ORIGIN,
  )
}

// The Galeria's Indicação (#567, map #452): a poster's menu lists the open Sessions where the logged-in Dono is a
// Presente, and nominating the film for one is #506's `nominateFilm`, as her. The answer says whether the film
// entered, was already on the list (it only gains the "indicado por" line), or why the engine refused it. One
// Session's Votos, nominations and redos run one at a time. Server only.

/** Her open Sessions as the engine gives them, or null when it fails. */
async function hersOpen(
  engine: Engine,
  person: string,
): Promise<OpenSession[] | null> {
  const open = await engine.run(openSessions, { owner: person })
  if (open.exitCode !== 0) {
    logEngineError(open)
    return null
  }
  return open.output.sessions.filter((s) =>
    new Set(attendeeSlugs(s.attendees)).has(person),
  )
}

/** The open Sessions where `person` is a Presente, the latest first, each
 * with the names of the others; none when the engine fails. */
async function nominationSessions(
  engine: Engine,
  person: string,
): Promise<NominationSession[]> {
  const [sessions, people] = await Promise.all([
    hersOpen(engine, person),
    engine.run(readPeople),
  ])
  const names = new Map(
    people.exitCode === 0 ? people.output.map((p) => [p.slug, p.name]) : [],
  )
  return (sessions ?? []).map((s) => ({
    id: s.id,
    date: s.date,
    others: attendeeSlugs(s.attendees)
      .filter((slug) => slug !== person)
      .map((slug) => names.get(slug) ?? slug),
  }))
}

function refusalOf(output: ErrorOutput): NominateAnswer {
  const { reason, message } = output.error
  if (reason === 'nomination_refused') return { refused: message }
  logEngineError({ output })
  return { error: failureOf({ output }) }
}

/** Nominates `film` for her open Session `session`. */
async function nominate(
  engine: Engine,
  person: string,
  { session, film }: { session: string; film: string },
): Promise<NominateAnswer> {
  const sessions = await hersOpen(engine, person)
  if (sessions === null) return { error: 'indisponivel' }
  const found = sessions.find((s) => s.id === session)
  if (!found) return { error: 'sessao' }
  const onList = sessionFilms(found.recommendation).some((f) => f.id === film)
  const done = await engine.run(nominateFilm({ session, person, film }), {
    owner: person,
  })
  if (done.exitCode !== 0) return refusalOf(done.output)
  return { nominated: onList ? 'na-lista' : 'entrou' }
}

/** Film → why it would not enter her open Session `session` (#1077), as
 * the Cartaz's sheet marks its search; empty for a Session she is not in. */
async function nominationCheckAsOwner(
  engine: Engine,
  person: string,
  session: string,
  films: readonly string[],
): Promise<Record<string, string>> {
  const sessions = await hersOpen(engine, person)
  if (!sessions?.some((s) => s.id === session)) return {}
  return nominationRefusals(engine, session, person, films, person)
}

/** `POST /galeria/indicar`: nominates the form's film for the form's
 * Session as the logged-in Dono, who signs the commit, and answers the
 * page's script in JSON. */
async function nominateFromGalleryAction(
  request: NominateFromGalleryCommand,
  owner: Viewer | null,
  engine: Engine,
  origin: string | undefined,
) {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const asked = parseNominate(request.data)
  const answer =
    asked === null
      ? ({ error: 'pedido' } as const)
      : await oneAtATime(asked.session, () =>
          nominate(engine, poster.person, asked),
        )
  return { value: answer }
}

/** The Indicação for the app, as the logged-in Dono. */
export const serveNominateFromGallery = async (
  request: NominateFromGalleryCommand,
) => {
  const { owner, origin } = await actingIdentity(request.http)
  return nominateFromGalleryAction(request, owner, appEngine(), origin)
}

/** Her open Sessions, for the app. */
export const appNominationSessions = (person: string) =>
  nominationSessions(appEngine(), person)

/** The sheet's check, for the app. */
export const appNominationCheck = (
  person: string,
  session: string,
  films: readonly string[],
) => nominationCheckAsOwner(appEngine(), person, session, films)

// The Finder guest never borrows the active Conta, even if an HTTP
// client also sent its cookie. Use the same Link checks as the web.
const linkDatabase = () => serverEnv().AUTH_DATABASE_PATH
export const anonymousLink = {
  accepts: (http: Request) => fromThisSite(http, serverEnv().APP_ORIGIN),
  read: (search: SessionLinkSearch) =>
    resolveSessionLink(search, appLinkEngine(), linkDatabase(), null),
  deck: (search: SessionLinkSearch) =>
    voteDeck(search, appLinkEngine(), linkDatabase(), null),
  questions: (search: SessionLinkSearch) =>
    pairwisePage(search, appLinkEngine(), linkDatabase()),
  practice: (search: SessionLinkSearch) =>
    swipeTutorialDoneByLink(search, appLinkEngine(), linkDatabase(), null),
  find: (search: SessionLinkSearch, term: string) =>
    nominateAnswer(
      { ...search, buscar: term },
      appLinkEngine(),
      linkDatabase(),
      null,
    ),
  answer: (command: PairwiseAnswerCommand) =>
    pairwiseAnswerAction(
      command,
      appLinkEngine(),
      linkDatabase(),
      serverEnv().APP_ORIGIN,
    ),
  nominate: (command: NominateCommand) =>
    nominateAction(
      command,
      appLinkEngine(),
      linkDatabase(),
      serverEnv().APP_ORIGIN,
      null,
    ),
  vote: (command: VotesCommand) =>
    voteAction(
      command,
      appLinkEngine(),
      linkDatabase(),
      serverEnv().APP_ORIGIN,
      null,
    ),
}
