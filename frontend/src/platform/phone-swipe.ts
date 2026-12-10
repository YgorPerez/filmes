// The same-phone swipe (#1482): Recomendar opens the new Session's
// Cartaz with the swipe over it, and the Dono's phone goes around the
// sofa, one Presente at a time (`ui/phone-turns.ts` keeps the turns).
// Each turn posts that Presente's Votos to `/sessoes/<id>/escolher`, as the
// Link da Sessão's swipe does (`castVotes`, signed by the Session's Dono,
// ADR 0005): a não is her Trocado and the Session is redone with the films
// that stay. No Ordem: the app's order holds. Server only.
//
// The deck is the Dono's on the link (`resolveSessionLink`, her own
// address, signed here): the films of the screen with their cards, every
// Presente's sheet, and the Presentes in turn order, the logged-in Dono
// first.

import { castVotes, type BillboardPerson, type Engine } from '@filmes/engine'
import { sessionLinkSearch } from '#/content/session-link-address'
import { appEngine, logEngineError } from './engine'
import { appPoster, formPoster } from './form-post'
import { serverEnv } from './server-env'
import {
  resolveSessionLink,
  signedSessionLinkPath,
  type LinkPerson,
  type SessionLinkView,
} from './session-link'
import {
  filmSheets,
  oneAtATime,
  redoKeeping,
  type DeckFilm,
} from './session-votes'

/** What the phone's swipe needs: the screen's films with their cards and
 * sheets, whom the sheets name, and who takes turns, the Dono first. */
export type PhoneDeck = {
  version: number
  films: DeckFilm[]
  people: BillboardPerson[]
  turns: LinkPerson[]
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

/** The deck of the open `session` for the phone of `owner`, a Dono among
 * its Presentes; null without one, or once tonight's film is confirmed:
 * the Votos closed (#398). */
export async function phoneDeck(
  session: string,
  owner: string,
  engine: Engine,
  database: string,
): Promise<PhoneDeck | null> {
  const link = await ownerLink(session, owner, engine, database)
  if (!link || link.tonight?.confirmed || link.films.length === 0) return null
  const { people, sheets } = await filmSheets(engine, session, 'all')
  return {
    version: link.version,
    films: link.films.map((film) => ({
      ...film,
      sheet: sheets.get(film.id) ?? null,
    })),
    people,
    turns: [
      ...link.attendees.filter((p) => p.person === owner),
      ...link.attendees.filter((p) => p.person !== owner),
    ],
  }
}

const filmsOf = (form: FormData, name: string) =>
  form.getAll(name).filter((v): v is string => typeof v === 'string')

/** `POST /sessoes/<id>/escolher`: one Presente's turn on the Dono's
 * phone. The form names her (`presente`) and carries her answers as the
 * link's deck does (`sim`, `nao`, `gostei`, `naogostei`, `nuncamais`,
 * `reveria`); the Session is redone when a film left. 204 when kept, 409
 * once the Votos closed, 404 for a Presente or a Session the Dono's phone
 * does not reach. Only a Dono among the Presentes, and only a form of
 * this site. */
export async function phoneVoteAction(
  request: Request,
  owner: { readonly person: string } | null,
  session: string,
  engine: Engine,
  database: string,
  origin: string | undefined,
): Promise<Response> {
  const poster = formPoster(request, owner, origin)
  if (poster instanceof Response) return poster
  const form = await request.formData()
  const person = form.get('presente')
  return oneAtATime(session, async () => {
    const link = await ownerLink(session, poster.person, engine, database)
    if (
      typeof person !== 'string' ||
      !link?.attendees.some((p) => p.person === person)
    )
      return answer(404)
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
      }),
    )
    if (cast.exitCode !== 0) {
      if (cast.output.error.reason === 'votes_closed') return answer(409)
      logEngineError(cast)
      return answer(500)
    }
    if (cast.output.regenerate)
      await redoKeeping(engine, session, cast.output.keep)
    return answer(204)
  })
}

const answer = (status: number) =>
  new Response(null, {
    status,
    headers: { 'Cache-Control': 'private, no-store' },
  })

// --- the app's -----------------------------------------------------------------

/** `phoneDeck` for the app. */
export const appPhoneDeck = (session: string, owner: string) =>
  phoneDeck(session, owner, appEngine(), serverEnv().AUTH_DATABASE_PATH)

/** The route of a turn's Votos, for the app. */
export const servePhoneVotes = async (request: Request, id: string) => {
  const { owner, origin } = await appPoster(request)
  return phoneVoteAction(
    request,
    owner,
    id,
    appEngine(),
    serverEnv().AUTH_DATABASE_PATH,
    origin,
  )
}
