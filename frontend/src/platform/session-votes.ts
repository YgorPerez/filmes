// The group swipe on the Link da Sessão (#182). A Presente votes yes or no
// on each film of the screen, or says she saw it and liked it or not (Vi e
// gostei / Vi e não gostei, #378), or, from a film's sheet, Nunca mais
// (#400: a no, and a film Veto on her at once); the deck's form posts it
// all to `/participar/votos`, with the films of her round (`deck`). She
// votes round after round until a match (#1529): each round is the
// engine's deck for her (`nextDeck`, the others' sins first), and a round
// with no sim deals her more films. A "vi" takes the film out like a no, and her taste
// waits for the Dono's yes (her own goes in at once). A no is a Trocar
// from that Presente: the Session is redone with the films that stay
// (`recommendSession` with `keep`, from the request the current version
// asked). Votos never touch taste. Her Já vi, mas reveria from the film
// sheet (`reveria`, #401) waits like a "vi", but the film stays. Server
// only.
// Each film of the deck carries its full sheet (#377): the public facts for
// anyone, and only the chosen Presente's own Evidence and Nota prevista;
// the Dono who opened the Session sees everyone's.
//
// Every post revalidates the link first (`resolveSessionLink`, with a
// Presente chosen; the opener only by her login, #376) and takes only a
// form of this site (`same-site.ts`). The Session is
// derived from the link, never from the form. Votos and the redo of one
// Session run one after another, so a redo always keeps the films of the
// screen that is current when it starts.

import {
  billboardModel,
  castVotes,
  matchWaitsOn,
  nextDeck,
  readSession,
  recommendSession,
  sessionRedoRequest,
  sessionVersions,
  shownFilms,
  swipeTutorialDone,
  swipeTutorialSeen,
  type BillboardFilm,
  type BillboardPerson,
  type Engine,
} from '@filmes/engine'
import {
  sessionLinkPath,
  sessionLinkSearch,
} from '#/content/session-link-address'
import {
  votePath,
  type VoteNotice,
  type VoteRefusal,
} from '#/content/session-votes-address'
import { failureOf, seeOther } from './form-post'
import { resolveSessionLink, type SessionLinkView } from './session-link'
import { fromThisSite } from './same-site'
import { logEngineError } from './engine'
import { sessionOwner } from './link-push'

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
}> {
  const made = await engine.run(
    billboardModel(
      viewer === 'all' ? { session } : { session, viewers: [viewer] },
    ),
    viewer === 'all' ? {} : { owner: viewer },
  )
  if (made.exitCode !== 0) {
    logEngineError(made)
    return { people: [], sheets: new Map() }
  }
  const { attendees, films } = made.output
  return {
    people: attendees.filter((p) => viewer === 'all' || p.slug === viewer),
    sheets: new Map(films.map((film) => [film.id, sheetOf(film)])),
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
}

export async function voteDeck(
  search: ReturnType<typeof sessionLinkSearch> & { fora?: string | undefined },
  engine: Engine,
  database: string,
  viewer: string | null,
): Promise<VoteDeck | null> {
  const link = await resolveSessionLink(search, engine, database, viewer)
  if (!link?.selected) return null
  // The Dono sees everyone's, as on the Cartaz (map #375).
  const [{ people, sheets }, { waits, round }] = await Promise.all([
    filmSheets(
      engine,
      link.session,
      link.selected.owner ? 'all' : link.selected.person,
    ),
    turnOf(engine, link.session, link.selected.person),
  ])
  // Her own Indicação counts as her sim (#967): it is not offered back
  // to her, and her Votos send it as one.
  const films = link.films.map((film) => ({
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
  search: ReturnType<typeof sessionLinkSearch>,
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

const filmsOf = (form: FormData, name: string) =>
  form.getAll(name).filter((v): v is string => typeof v === 'string')

/** The Sessão redone after the votes, with `keep` kept; false when the
 * engine could not redo it. */
export async function redoKeeping(
  engine: Engine,
  session: string,
  keep: readonly string[],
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
  const redone = await redoList({ ...asked.output, keep: [keep.join(',')] })
  if (redone.exitCode !== 0) logEngineError(redone)
  return redone.exitCode === 0
}

/** `POST /participar/votos?sessao=…&chave=…&presente=…`: records the
 * chosen Presente's Votos, redoes the Session if a film left or the order
 * changed, and returns to the deck with what happened. `viewer` is the
 * logged-in Dono's Pessoa, or null: only she votes as the opener (#376). */
export async function voteAction(
  request: Request,
  engine: Engine,
  database: string,
  origin: string | undefined,
  viewer: string | null,
): Promise<Response> {
  if (!fromThisSite(request, origin))
    return new Response('Origem recusada', { status: 403 })
  const search = sessionLinkSearch(
    Object.fromEntries(new URL(request.url).searchParams),
  )
  const back = () =>
    seeOther(
      search.sessao && search.chave
        ? sessionLinkPath(search.sessao, search.chave, search.presente)
        : '/participar',
    )
  const form = await request.formData()
  return oneAtATime(search.sessao ?? '', async () => {
    const link = await resolveSessionLink(search, engine, database, viewer)
    if (!link?.selected) return back()
    const onScreen = new Set(link.films.map((f) => f.id))
    // A sim on a film that already left: the engine skips it, and the
    // deck says so.
    const stale = filmsOf(form, 'sim').filter((film) => !onScreen.has(film))
    const deck = (outcome: { feito?: VoteNotice; erro?: VoteRefusal }) =>
      seeOther(
        votePath(
          'votar',
          search,
          stale.length > 0 && outcome.feito
            ? { ...outcome, fora: stale.slice(0, 10).join(',') }
            : outcome,
        ),
      )
    const votes = [
      ...filmsOf(form, 'sim').map((film) => ({ film, vote: 'yes' as const })),
      ...filmsOf(form, 'nao').map((film) => ({ film, vote: 'no' as const })),
    ]
    const seen = [
      ...filmsOf(form, 'gostei').map((film) => ({
        film,
        reaction: 'like' as const,
      })),
      ...filmsOf(form, 'naogostei').map((film) => ({
        film,
        reaction: 'dislike' as const,
      })),
    ]
    const cast = await engine.run(
      castVotes({
        session: link.session,
        person: link.selected.person,
        version: Number(form.get('versao')) || link.version,
        votes,
        seen,
        never: filmsOf(form, 'nuncamais'),
        rewatch: filmsOf(form, 'reveria'),
        deck: filmsOf(form, 'deck'),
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
    const more = filmsOf(form, 'deck').length > 0 && !cast.output.turnDone
    const done = (feito: VoteNotice) => deck({ feito: more ? 'mais' : feito })
    if (!cast.output.regenerate) return done('votado')
    if (!(await redoKeeping(engine, link.session, cast.output.keep)))
      return deck({ erro: 'regerar' })
    return done(cast.output.dropped.length > 0 ? 'regerada' : 'atualizada')
  })
}
