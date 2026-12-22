import { Effect } from 'effect'
import { billboard } from '../billboard/billboard.ts'
import { engineError } from '../runtime/EngineError.ts'
import { listSessions } from '../sessions/directory.ts'
import { withOpenWords } from '../sessions/open-words.ts'
import { pyStrValue } from '../data/yaml.ts'
import { readAnySession, sessionAttendees } from '../sessions/file.ts'
import { castVotesNow } from '../sessions/cast.ts'
import {
  latestVotes,
  sharedResponses,
  sharedTurnOf,
  sharedPlanOf,
  waitingOf,
  type CastVotesRequest,
} from '../sessions/votes.ts'
import { groupMembers, type GroupAccess } from './history.ts'

// The Sessões of a Casa on its TV and phone (#2156, map #2146). A paired
// device acts for the Casa, never as a Pessoa: it reads any Sessão of its
// Casa whose Presentes are all current members it may show (none locked),
// whoever opened it, and it confirms Hoje é este only in the Sessão it
// opened itself (`tvTonight`, ADR 0014). It never receives Evidence: the
// server's view model leaves it out for the Casa (session-view.ts).

// Not `not_found`: the device reads that as its pairing revoked.
const outside = () =>
  engineError('invalid_usage', 'Esta Sessão não é desta Casa.')

type Group = Effect.Success<ReturnType<typeof groupMembers>>

/** The Presentes are all members the device may show. */
const ofTheCasa = (group: Group, attendees: readonly string[]) =>
  attendees.length > 0 &&
  attendees.every(
    (slug) =>
      !group.locked.has(slug) && group.members.some((p) => p.slug === slug),
  )

/** The Sessão `session` of the device's Casa, with its Presentes; any
 * other is `outside`. */
const casaSession = Effect.fnUntraced(function* (
  group: Group,
  session: string,
) {
  const { frontmatter: front } = yield* readAnySession(session).pipe(
    Effect.catchIf(
      (e) => e.code === 'unknown_session' || e.code === 'deleted_session',
      () => outside(),
    ),
  )
  const attendees = sessionAttendees(front)
  if (front.get('household') !== group.h.slug || !ofTheCasa(group, attendees))
    return yield* outside()
  return { front, attendees }
})

/** The Sessão `session` as the paired device `token` reads it: its Cartaz,
 * with nobody named "Você"; the Presentes who sent no Votos yet
 * (`waiting`), also before any yes gives a suggestion; and whether this
 * device opened it (`mine`), which makes Hoje é este its to confirm. With
 * `voter`, the profile chosen on the device (#2172): her standing Votos,
 * and whether she may vote here (`canVote`: a Presente, the Votos open). */
export const tvSessionRead = Effect.fnUntraced(function* (
  token: GroupAccess,
  session: string,
  voter?: string,
  shared?: boolean,
) {
  const group = yield* groupMembers(token)
  const { front, attendees } = yield* casaSession(group, session)
  const { billboard: model } = yield* billboard({ session })
  const votes = voter && attendees.includes(voter) && !group.locked.has(voter)
  return {
    billboard: {
      ...model,
      attendees: model.attendees.map((p) => ({ ...p, label: p.name })),
    },
    ...(shared &&
      votes &&
      attendees.length > 1 && { responses: sharedResponses(front) }),
    waiting: waitingOf(front),
    sharedPlan: votes ? sharedPlanOf(front) : undefined,
    shared: votes ? sharedTurnOf(front) : undefined,
    date: pyStrValue(front.get('date') ?? ''),
    mine: front.get('tv_device') === group.id,
    votes: votes ? Object.fromEntries(latestVotes(front, voter)) : {},
    canVote: Boolean(votes) && model.open && !model.tonight?.confirmed,
  }
})

/** The device votes for `person`, a Presente of a Sessão of its Casa
 * (#2172): the profile chosen on it, as the same phone signs for each
 * Presente on the web's Cartaz (ADR 0005). Each Voto on the current list. */
export const tvVote = Effect.fnUntraced(function* (
  token: GroupAccess,
  session: string,
  person: string,
  votes: CastVotesRequest['votes'],
  extra: Pick<CastVotesRequest, 'seen' | 'never' | 'rewatch'> = {},
  shared?: CastVotesRequest['shared'],
  deck?: string[],
) {
  const group = yield* groupMembers(token)
  const { attendees } = yield* casaSession(group, session)
  if (!attendees.includes(person) || group.locked.has(person))
    return yield* engineError(
      'invalid_usage',
      'Esta Pessoa não está entre os Presentes da Sessão.',
    )
  return yield* castVotesNow({
    session,
    person,
    votes,
    shared,
    deck,
    rewatch: extra.rewatch ?? [],
    seen: extra.seen ?? [],
    never: extra.never ?? [],
  })
})

/** How many Sessões the device lists: the latest of its Casa. */
const LISTED = 5

/** Keep all open slots when the device also requests recent responses. An
 * open one names its Presentes, all members this device may show, and its
 * confirmed film (#2822). */
export const tvSessions = Effect.fnUntraced(function* (
  token: GroupAccess,
  includeTold = false,
) {
  const group = yield* groupMembers(token)
  const { sessions } = yield* listSessions
  const listed = sessions.filter(
    (s) =>
      (s.open || (includeTold && !!s.chosen)) &&
      s.household?.household === group.h.slug &&
      Array.isArray(s.attendees) &&
      ofTheCasa(
        group,
        s.attendees.filter((a): a is string => typeof a === 'string'),
      ),
  )
  const named = yield* withOpenWords([
    ...listed.filter((s) => s.open).slice(0, LISTED),
    ...listed.filter((s) => !s.open).slice(0, LISTED),
  ])
  return {
    sessions: named.map((s) => ({
      id: s.id,
      date: s.date,
      version: s.version,
      ...(!s.open && { told: true }),
      ...(includeTold &&
        (s.chosen || s.tonight) && { film: s.chosen ?? s.tonight }),
      ...(s.people && { people: s.people }),
      ...(s.filmTitle && { filmTitle: s.filmTitle }),
    })),
  }
})
