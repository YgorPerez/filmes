import type { MutationFields } from '#/content/form-fields'
import {
  type Mutation,
  type Result,
  authorize,
  identity,
  isResult,
} from './form-post'
// The same-phone swipe (#1482, #1530): the Session's Votar opens it over
// the Cartaz, and the Dono's phone goes around the sofa, one Presente at a
// time (`ui/phone-turns.ts` keeps the turns). The voting loops until a
// match (#1529): each turn is the engine's deck for that Presente
// (`nextDeck`: the others' sins first, then the films nobody voted on, the
// list's size), and the phone asks for the next one after each turn's post
// (`phoneDeal`). Each turn posts that Presente's Votos to
// `/sessoes/<id>/escolher`, as the Link da Sessão's swipe does
// (`castVotes`, signed by the Session's Dono, ADR 0005): a não is her
// Trocado and the Session is redone with the films that stay. Server only.
//
// The cards and sheets are the Dono's on the link (`resolveSessionLink`,
// her own address, signed here), and the Presentes take turns in order,
// the logged-in Dono first.

import {
  castVotes,
  undoNo,
  matchAmong,
  mostYes,
  nextDeck,
  readSession,
  type BillboardPerson,
  type Engine,
} from '@filmes/engine'
import { sessionLinkSearch } from '#/content/session-link-address'
import { VOTE_BATCH_SIZE } from '#/content/session-votes-address'
import { appEngine, logEngineError } from './engine'
import { serverEnv } from './server-env'
import {
  resolveSessionLink,
  signedSessionLinkPath,
  type LinkPerson,
  type SessionLinkView,
} from './session-link'
import {
  filmSheets,
  holding,
  oneAtATime,
  redoKeeping,
  requestOf,
  type DeckFilm,
  type FilmSheet,
} from './session-votes'

/** A film of a turn: the link's, its sheet, and who said yes to it. */
export type PhoneFilm = DeckFilm & { yes: readonly string[] }

/** What the phone asks for after a turn: whose turn came before
 * (`after`, null at the start), whether she goes again (her turn had no
 * sim, #1529), who is away tonight (she votes by the Link), and whether
 * her deck is a batch of 5 (#1586). */
export type DealAsk = {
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
    yes,
  })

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
  const cards = new Map(link.films.map((film) => [film.id, film]))
  const asFilm = phoneFilmOf(cards, sheets)
  const turns = [
    ...link.attendees.filter((p) => p.person === owner),
    ...link.attendees.filter((p) => p.person !== owner),
  ]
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
      tonight: asFilm({ id: link.tonight.film, title: link.tonight.title }),
    }
  const order = turnOrder(
    turns.map((p) => p.person),
    ask,
  )
  for (const person of order) {
    const size = ask.batch ? VOTE_BATCH_SIZE : undefined
    const deck = nextDeck(front, person, size).filter((f) => cards.has(f.id))
    if (deck.length > 0)
      return {
        ...base,
        tonight: null,
        person,
        films: deck.map((f) => asFilm(f, f.yes)),
      }
  }
  const away = new Set(ask.away)
  const here = turns.map((p) => p.person).filter((p) => !away.has(p))
  const match = matchAmong(front, here)
  if (match !== undefined)
    return { ...base, tonight: null, match: asFilm({ id: match }) }
  const most = mostYes(front, here)
  return { ...base, tonight: null, most: most ? asFilm(most) : null }
}

const filmsOf = (form: MutationFields, name: string) =>
  form.getAll(name).filter((v): v is string => typeof v === 'string')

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
  request: Mutation,
  owner: { readonly person: string } | null,
  session: string,
  engine: Engine,
  database: string,
  origin: string | undefined,
): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const form = request.fields
  const person = form.get('presente')
  return oneAtATime(session, async () => {
    const link = await ownerLink(session, poster.person, engine, database)
    if (
      typeof person !== 'string' ||
      !link?.attendees.some((p) => p.person === person)
    )
      return answer(404)
    // Desfazer on a não saved at once (#1586).
    const undone = form.get('desfazer')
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
        votes: [
          ...filmsOf(form, 'sim').map((film) => ({
            film,
            vote: 'yes' as const,
          })),
          ...filmsOf(form, 'nao').map((film) => ({
            film,
            vote: 'no' as const,
          })),
        ],
        seen: [
          ...filmsOf(form, 'gostei').map((film) => ({
            film,
            reaction: 'like' as const,
          })),
          ...filmsOf(form, 'naogostei').map((film) => ({
            film,
            reaction: 'dislike' as const,
          })),
        ],
        never: filmsOf(form, 'nuncamais'),
        rewatch: filmsOf(form, 'reveria'),
        deck: filmsOf(form, 'deck'),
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
export const servePhoneVotes = (request: Mutation, id: string) =>
  // Held from the moment it arrives: the hand-off does not wait for it,
  // and a Cartaz read meanwhile waits instead (#1584).
  holding(id, async () => {
    const { owner, origin } = await identity(request.http)
    return phoneVoteAction(
      request,
      owner,
      id,
      appEngine(),
      serverEnv().AUTH_DATABASE_PATH,
      origin,
    )
  })
