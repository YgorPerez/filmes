// The Sessões of a phone signed in with her own Conta (#2172, map #2146, ADR 0017): what `/api/pessoal/sessoes` and
// `/api/pessoal/sessao` read, and the Voto, the Hoje é este and the Pedir filme she posts. The view is the Sessão's
// one view model (`session-view.ts`), as the web's Cartaz builds it for her; each action is the engine operation the
// web's form runs, as her Conta, so who may vote or confirm stays the engine's: a Presente votes for herself, and a
// Dono among the Presentes confirms. Server only.

import {
  billboard,
  confirmTonight,
  castVotesNow,
  listSessions,
  pyStrValue,
  readSession,
  sessionVotesOf,
  waitingOf,
  type Engine,
  type ErrorOutput,
  type Outcome,
  type PersonLogin as Owner,
} from '@filmes/engine'
import type { SessionView } from '@filmes/finder/session-view'
import { voteAsked, voted } from './device-sessions'
import type { SocialCaller } from './finder-social'
import { sessionInvite } from './session-link'
import { sessionView } from './session-view'
import { voteNow } from './session-votes'
import { openRequested, personSessions } from './sessions'

const reply = (body: unknown, status = 200) =>
  Response.json(body, {
    status,
    headers: { 'Cache-Control': 'private, no-store' },
  })

const invalid = () => reply({ error: 'invalid_request' }, 400)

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
async function readSessions(_url: URL, engine: Engine) {
  const listed = await engine.run(listSessions)
  if (listed.exitCode !== 0) return refused(listed)
  const sessions = listed.output.sessions
    .filter((s) => s.open)
    .slice(0, LISTED)
    .map(({ id, date }) => ({ id, date }))
  return reply({ sessions })
}

/** The Sessão `id` as `person` sees it: the web Cartaz's view, with her
 * Votos while she is a Presente and they are open. */
export async function personSessionView(
  engine: Engine,
  id: string,
  person: string,
): Promise<Outcome<SessionView>> {
  const [made, read, votes] = await Promise.all([
    engine.run(billboard({ session: id })),
    engine.run(readSession(id)),
    engine.run(sessionVotesOf(id, person)),
  ])
  if (read.exitCode !== 0) return read
  if (made.exitCode !== 0) return made
  if (votes.exitCode !== 0) return votes
  const model = made.output.billboard
  const front = read.output.frontmatter
  const attends = model.attendees.some((p) => p.slug === person)
  const open = model.open && !model.tonight?.confirmed
  const view = await sessionView(
    engine,
    {
      billboard: model,
      waiting: waitingOf(front),
      date: pyStrValue(front.get('date') ?? ''),
      invite: open && attends ? await sessionInvite(engine, id) : null,
      canConfirm: attends,
      voter: attends ? { votes: votes.output } : null,
    },
    { kind: 'person', person },
  )
  return { exitCode: 0, output: view }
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
  if (!asked || !SESSION.test(asked.session)) return invalid()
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

/** `sessao-pedir`: Pedir filme, the Presentes and her words. */
const ask: SessionAct = async ({ attendees, request }, engine, poster) => {
  const people = Array.isArray(attendees) ? attendees : null
  if (
    !people ||
    people.length === 0 ||
    people.length > 20 ||
    !people.every((p) => isText(p, 64)) ||
    (request !== undefined && typeof request !== 'string') ||
    (typeof request === 'string' && request.length > 400)
  )
    return invalid()
  const opened = await openRequested(
    {
      attendees: people,
      moods: [],
      filters: {},
      ...(typeof request === 'string' && request.trim() && { request }),
    },
    poster.person,
    personSessions(engine, poster.person),
  )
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
