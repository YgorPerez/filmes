import {
  billboard,
  isPartial,
  pyStrValue,
  readSession,
  sharedTurnOf,
  sessionVotesOf,
  waitingOf,
  tvSessionRead,
  tvSessions,
  tvHomeSessions,
  tvRepeatSession,
  tvVote,
  type Billboard,
  type Engine,
  type Outcome,
  type SessionSummary,
} from '@filmes/engine'
import type { HomeSessions } from '@filmes/finder/home-sessions'
import {
  isSharedAction,
  type SharedAction,
  type SessionView,
  type SessionVote,
  sharedResponse,
  type SharedVote,
} from '@filmes/finder/session-view'
import { billboardEditor } from './billboard-actions'
import { homeSessions, homeShelf } from './home-sessions'
import { sessionItem, type SessionPerson } from './session-item'
import { sessionRows } from './session-rows'
import { sessionInvite } from './session-link'
import { sessionView, type SessionSource } from './session-view'
import { voteNow } from './session-votes'

// The Sessões of a Casa on its TV and phone (#2156): `POST /api/tv/sessoes`
// lists the open ones, `POST /api/tv/sessao-ler` returns one as the Sessão's
// view model, the same the web's Cartaz reads, for the Casa (no Evidence).
// A device that sends the `revision` it has gets `{same: true}` while
// nothing changed: it asks again every few seconds while the Sessão is on
// its screen. With `person`, the profile chosen on it, the view carries her
// Votos, and `POST /api/tv/sessao-votar` casts one for her (#2172).

/** `sessao-ler`: the Sessão `session` for the device `token`, with the
 * Votos of `voter` when she is one of its Presentes. */
export async function deviceSessionRead(
  engine: Engine,
  token: string,
  session: string,
  revision?: string,
  voter?: string,
  shared = false,
): Promise<Outcome<SessionView | { same: true }>> {
  const read = await engine.run(tvSessionRead(token, session, voter, shared))
  if (read.exitCode !== 0) return read
  const { billboard, waiting, date, mine, votes, canVote, partial } =
    read.output
  const open = billboard.open && !billboard.tonight?.confirmed
  const view = await sessionView(
    engine,
    {
      billboard,
      waiting,
      date,
      partial,
      invite: open ? await sessionInvite(engine, session) : null,
      canConfirm: mine,
      editor:
        mine && canVote && !read.output.shared
          ? billboardEditor(billboard, voter)
          : undefined,
      canShareVoting: canVote,
      ...(read.output.responses && { responses: read.output.responses }),
      shared: read.output.shared,
      sharedPlan: read.output.sharedPlan,
      voter: canVote ? { votes } : null,
    },
    { kind: 'casa' },
  )
  return {
    exitCode: 0,
    output: view.revision === revision ? { same: true } : view,
  }
}

/** A Sessão of the list, an open one with the words of `withOpenWords`. */
type Named = SessionSummary & {
  readonly people?: readonly string[]
  readonly filmTitle?: string
}

/** The Sessões an app lists, each with its row (#2981). The fields beside
 * `row` are what the apps from before it read (#2822). */
export async function listedSessions(
  engine: Engine,
  sessions: readonly Named[],
  people: readonly SessionPerson[],
  self?: string,
) {
  const known = new Map(people.map((p) => [p.person, p]))
  const rows = await sessionRows(
    engine,
    sessions.map((s) => sessionItem(s, known)),
    self,
  )
  return sessions.map((s, index) => {
    const film = s.chosen ?? s.tonight
    return {
      id: s.id,
      date: s.date,
      ...(!s.open && { told: true as const }),
      ...(film && { film }),
      ...(s.people && { people: s.people }),
      ...(s.filmTitle && { filmTitle: s.filmTitle }),
      row: rows[index]!,
    }
  })
}

/** `sessoes`: the Sessões of the device's Casa. */
export async function deviceSessions(
  engine: Engine,
  token: string,
  includeTold = false,
) {
  const read = await engine.run(tvSessions(token, includeTold))
  if (read.exitCode !== 0) return read
  const { sessions, people } = read.output
  return {
    exitCode: 0 as const,
    output: { sessions: await listedSessions(engine, sessions, people) },
  }
}

/** Início's Sessões for `person`, the profile chosen on the device `token`
 * of a Casa: only the Casa's, with everyone named. */
export async function deviceHomeSessions(
  engine: Engine,
  token: string,
  person: string,
): Promise<Outcome<HomeSessions>> {
  const read = await engine.run(tvHomeSessions(token, person))
  if (read.exitCode !== 0) return read
  const people = new Map(read.output.people.map((p) => [p.person, p]))
  const shelf = homeShelf(engine)
  return {
    exitCode: 0,
    output: await homeSessions(
      person,
      read.output.sessions.map((s) => sessionItem(s, people)),
      shelf,
      { today: await shelf.today() },
    ),
  }
}

/** Refazer on Início (#2944): the Casa asks again as its Sessão `session`
 * was asked. */
export const deviceRepeat = (engine: Engine, token: string, session: string) =>
  engine.run(tvRepeatSession(token, session))

/** A Voto as the phone and the TV send it (#2172). */
export type VoteAsked = {
  session: string
  film: string
  vote: SessionVote
  shared?: SharedAction
}

/** The Voto of a device's body, or null when it cannot be one. */
export function voteAsked(body: Record<string, unknown>): VoteAsked | null {
  const { session, film, vote, shared } = body
  if (shared !== undefined && !isSharedAction(shared)) return null
  return typeof session === 'string' &&
    typeof film === 'string' &&
    (vote === 'yes' || vote === 'no')
    ? { session, film, vote, ...(shared && { shared }) }
    : null
}

/** What a cast Voto answers: the match it made, if any. */
export const voted = (
  cast: Outcome<{ match: { film: string; title: string } | null }>,
): Outcome<{ ok: true; match: { film: string; title: string } | null }> =>
  cast.exitCode === 0
    ? { exitCode: 0, output: { ok: true, match: cast.output.match } }
    : cast

const isReaction = (vote: unknown) =>
  vote === 'love' || vote === 'like' || vote === 'dislike' || vote === 'hate'

/** `sessao-votar`: the device votes for `person`, a Presente of a Sessão of
 * its Casa, and the Sessão is redone when a film left. */
export function deviceVoteAsked(body: Record<string, unknown>) {
  const { session, film, vote, shared } = body
  if (shared !== undefined && !isSharedAction(shared)) return null
  if (
    typeof session === 'string' &&
    typeof film === 'string' &&
    (vote === 'want' ||
      vote === 'willing' ||
      (shared === 'answer' &&
        (vote === 'love-want' || vote === 'love-willing')) ||
      isReaction(vote) ||
      vote === 'never')
  )
    return {
      session,
      film,
      vote,
      shared,
      rated: shared === 'answer' && body.rated === true,
    } satisfies {
      rated: boolean
      shared?: SharedAction
      session: string
      film: string
      vote: SharedVote
    }
  return voteAsked(body)
}

export async function deviceVote(
  engine: Engine,
  token: string,
  person: string,
  {
    session,
    film,
    vote,
    rated,
    shared,
  }: Omit<VoteAsked, 'vote'> & { vote: SharedVote; rated?: boolean },
) {
  const { response, rewatch } = sharedResponse(vote)
  return voted(
    await voteNow(engine, session, () =>
      engine.run(
        tvVote(
          token,
          session,
          person,
          response === 'want' || response === 'willing'
            ? [{ film, vote: 'yes', response }]
            : vote === 'yes' || vote === 'no'
              ? [{ film, vote }]
              : [],
          rewatch
            ? { seen: [{ film, reaction: 'love', rated }], rewatch: [film] }
            : isReaction(vote)
              ? { seen: [{ film, reaction: vote, rated }] }
              : vote === 'never'
                ? { never: [film] }
                : {},
          shared,
          [film],
        ),
      ),
    ),
  )
}

/** The Sessão `id` as `person` sees it: the web Cartaz's view, with her
 * Votos while she is a Presente and they are open. */
export async function personSessionView(
  engine: Engine,
  id: string,
  person: string,
): Promise<Outcome<SessionView>> {
  const [made, read, votes] = await Promise.all([
    engine.run(billboard({ session: id, installedApp: true }), {
      owner: person,
    }),
    engine.run(readSession(id)),
    engine.run(sessionVotesOf(id, person)),
  ])
  if (read.exitCode !== 0) return read
  if (made.exitCode !== 0) return made
  if (votes.exitCode !== 0) return votes
  const source = await personSource(engine, person, {
    billboard: made.output.billboard,
    front: read.output.frontmatter,
    votes: votes.output,
  })
  const view = await sessionView(engine, source, { kind: 'person', person })
  return { exitCode: 0, output: view }
}

type PersonRead = {
  billboard: Billboard
  front: Parameters<typeof waitingOf>[0]
  votes: Readonly<Record<string, SessionVote>>
}

/** What `person` sees of a Sessão: Hoje é este hers to confirm, her Votos
 * and the invite while she is a Presente. */
async function personSource(
  engine: Engine,
  person: string,
  { billboard: model, front, votes }: PersonRead,
): Promise<SessionSource> {
  const attends = model.attendees.some((p) => p.slug === person)
  const open = model.open && !model.tonight?.confirmed
  return {
    billboard: model,
    evidence: attends,
    waiting: waitingOf(front),
    date: pyStrValue(front.get('date') ?? ''),
    partial: isPartial(front),
    invite: open && attends ? await sessionInvite(engine, model.session) : null,
    canConfirm: attends,
    editor:
      front.get('owner') === person && !sharedTurnOf(front)
        ? billboardEditor(model, person)
        : undefined,
    voter: attends ? { votes } : null,
  }
}
