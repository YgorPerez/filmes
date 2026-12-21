// The Sessões of a phone signed in with her own Conta (#2172, map #2146, ADR 0017): what `/api/pessoal/sessoes` and
// `/api/pessoal/sessao` read, and the Voto, the Hoje é este and the Pedir filme she posts. The view is the Sessão's
// one view model (`session-view.ts`), as the web's Cartaz builds it for her; each action is the engine operation the
// web's form runs, as her Conta, so who may vote or confirm stays the engine's: a Presente votes for herself, and a
// Dono among the Presentes confirms. Server only.

import {
  confirmTonight,
  castVotesNow,
  listSessions,
  openSessionOfToday,
  type Engine,
  type ErrorOutput,
  type Outcome,
  type PersonLogin as Owner,
} from '@filmes/engine'
import { sessionPeople } from './households'
import { invalid, reply } from './app-reply'
import { personSessionView, voteAsked, voted } from './device-sessions'
import { openAsked } from './film-page'
import type { SocialCaller } from './finder-social'
import { voteNow } from './session-votes'

/** The engine's refusal as the phone reads it: the code, with its status. */
function refused({ output }: { output: ErrorOutput }) {
  const { code, reason } = output.error
  const status =
    code === 'unknown_session' || code === 'not_found'
      ? 404
      : code === 'invalid_usage' || code === 'closed_session'
        ? 400
        : 503
  return reply({ error: reason ?? code }, status)
}

const answer = <A>(outcome: Outcome<A>) =>
  outcome.exitCode === 0 ? reply(outcome.output) : refused(outcome)

/** How many open Sessões the phone lists: the latest she sees. */
const LISTED = 10

/** `GET sessoes`: the open Sessões she sees, the latest first. */
async function readSessions(_url: URL, engine: Engine, caller: SocialCaller) {
  const listed = await engine.run(listSessions)
  if (listed.exitCode !== 0) return refused(listed)
  const current = await engine.run(openSessionOfToday)
  const today = current.exitCode === 0 ? current.output : null
  const people = today && (await sessionPeople(engine, caller.owner.person))
  const names = new Map(
    people?.exitCode === 0 ? people.output.map((p) => [p.person, p.name]) : [],
  )
  const sessions = listed.output.sessions
    .filter((s) => s.open)
    .filter((s, index) => index < LISTED || s.id === today?.id)
    .map(({ id, date }) => ({
      id,
      date,
      ...(today?.id === id && {
        active: today.attendees.map((p) => names.get(p) ?? p),
      }),
    }))
  return reply({ sessions })
}

const SESSION = /^[\w.-]{1,80}$/

/** `GET sessao?id=&revision=`: one Sessão, `{same: true}` while its
 * revision holds. */
async function readOne(url: URL, engine: Engine, caller: SocialCaller) {
  const id = url.searchParams.get('id')
  if (!id || !SESSION.test(id)) return invalid()
  const read = await personSessionView(engine, id, caller.owner.person)
  if (read.exitCode !== 0) return refused(read)
  const same = read.output.revision === url.searchParams.get('revisao')
  return reply(same ? { same: true } : read.output)
}

/** Her Sessões' reads. */
export const SESSION_READERS = {
  sessoes: readSessions,
  sessao: readOne,
} satisfies Record<
  string,
  (url: URL, engine: Engine, caller: SocialCaller) => Promise<Response>
>

type SessionAct = (
  body: Record<string, unknown>,
  engine: Engine,
  poster: Owner,
) => Promise<Response>

const isText = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= max

/** `sessao-votar`: her Voto, as herself. */
const vote: SessionAct = async (body, engine, poster) => {
  const asked = voteAsked(body)
  if (!asked || asked.shared || !SESSION.test(asked.session)) return invalid()
  const { session, film } = asked
  const cast = await voteNow(engine, session, () =>
    engine.run(
      castVotesNow({
        session,
        person: poster.person,
        votes: [{ film, vote: asked.vote }],
      }),
    ),
  )
  return answer(voted(cast))
}

/** `sessao-hoje`: Hoje é este, as a Dono among the Presentes. */
const tonight: SessionAct = async ({ session, film }, engine) => {
  if (!isText(session, 80) || !isText(film, 20) || !/^tt\d+$/u.test(film))
    return invalid()
  return answer(await engine.run(confirmTonight({ session, film })))
}

/** The Presentes of Pedir filme, from 1 to 20 slugs, or null. */
function peopleOf(attendees: unknown) {
  if (!Array.isArray(attendees) || attendees.length > 20) return null
  const people = attendees.filter((p): p is string => isText(p, 64))
  return people.length > 0 && people.length === attendees.length ? people : null
}

/** Her words, trimmed, '' without any; null when too long. */
const wordsOf = (request: unknown) =>
  request === undefined
    ? ''
    : typeof request === 'string' && request.length <= 400
      ? request.trim()
      : null

/** Pedir filme's body: the Presentes and her words, or null. */
function askedOf({ attendees, request }: Record<string, unknown>) {
  const people = peopleOf(attendees)
  const words = wordsOf(request)
  if (people === null || words === null) return null
  return { attendees: people, ...(words && { request: words }) }
}

/** `sessao-pedir`: Pedir filme, the Presentes and her words. */
const ask: SessionAct = async (body, engine, poster) => {
  const asked = askedOf(body)
  if (!asked) return invalid()
  const opened = await openAsked(engine, poster.person, {
    ...asked,
    moods: [],
    filters: {},
  })
  return 'id' in opened
    ? reply({ ok: true, id: opened.id })
    : reply({ error: opened.refused }, 400)
}

const SESSION_ACTS: Readonly<Record<string, SessionAct>> = {
  'sessao-votar': vote,
  'sessao-hoje': tonight,
  'sessao-pedir': ask,
}

export const isSessionAction = (action: string) =>
  Object.hasOwn(SESSION_ACTS, action)

/** One of her Sessão actions, with its JSON body. */
export async function sessionAction(
  action: string,
  request: Request,
  engine: Engine,
  poster: Owner,
) {
  const raw: unknown = await request.json().catch(() => null)
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw))
    return invalid()
  return SESSION_ACTS[action]!(raw as Record<string, unknown>, engine, poster)
}
