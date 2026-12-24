import { Effect } from 'effect'
import { billboard } from '../billboard/billboard.ts'
import { engineError } from '../runtime/EngineError.ts'
import {
  isPartial,
  listSessions,
  type SessionSummary,
} from '../sessions/directory.ts'
import { withOpenWords } from '../sessions/open-words.ts'
import { pyStrValue } from '../data/yaml.ts'
import {
  currentVersion,
  readAnySession,
  sessionAttendees,
} from '../sessions/file.ts'
import { versionRequest } from '../sessions/redo.ts'
import { castVotesNow } from '../sessions/cast.ts'
import {
  latestVotes,
  sharedResponses,
  sharedTurnOf,
  sharedPlanOf,
  waitingOf,
  type CastVotesRequest,
} from '../sessions/votes.ts'
import {
  expandSeed,
  SEED_PICKS_MAX,
  seedGrid,
  type SeedGridRequest,
  type SeedTile,
} from '../recommendation/candidates.ts'
import { groupLimit } from './child-limit.ts'
import { groupMembers, tvSession, type GroupAccess } from './history.ts'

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
    partial: isPartial(front),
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

/** How many told Sessões the device lists: the latest of its Casa. */
const LISTED = 5

const textsOf = (values: unknown) =>
  Array.isArray(values)
    ? values.filter((a): a is string => typeof a === 'string')
    : []

/** A Session of the Casa the device may show. */
const listedFor = (group: Group) => (s: SessionSummary) =>
  s.household?.household === group.h.slug &&
  ofTheCasa(group, textsOf(s.attendees))

/** The members of the Casa, as a Sessão's page names its Presentes. */
const namedMembers = (group: Group) =>
  group.members.map(({ slug, name, owner }) => ({ person: slug, name, owner }))

/** The Sessões Início says of `person`, the profile chosen on the device
 * (#2944): those of the Casa she is in, the latest first, and the members
 * who may be named. */
export const tvHomeSessions = Effect.fnUntraced(function* (
  token: GroupAccess,
  person: string,
) {
  const group = yield* groupMembers(token)
  const { sessions } = yield* listSessions
  return {
    sessions: sessions
      .filter(listedFor(group))
      .filter((s) => textsOf(s.attendees).includes(person)),
    people: namedMembers(group),
  }
})

/** Refazer on the device's Início (#2944): the Casa asks again with the
 * group and the request of its Session `session`. */
export const tvRepeatSession = Effect.fnUntraced(function* (
  token: GroupAccess,
  session: string,
) {
  const { front, attendees } = yield* casaSession(
    yield* groupMembers(token),
    session,
  )
  const { attendees: _, ...asked } = versionRequest(currentVersion(front))
  return yield* tvSession(token, attendees, asked)
})

/** The tiles of Parecido com on the device (#3192): the grid of the site for
 * these members of the Casa, one alone too, or with `film` the titles like
 * the one she just picked. It opens on what one of them has seen, or on
 * every title where that is none. Never whose Nota brought a tile; a "só eu"
 * watch is a title not seen here, and only what the youngest child among
 * them may see comes. */
export const tvSeeds = Effect.fnUntraced(function* (
  token: GroupAccess,
  request: Pick<SeedGridRequest, 'attendees' | 'kind' | 'anime'> & {
    readonly film?: string
    readonly shown?: readonly string[]
  },
) {
  const group = yield* groupMembers(token)
  const { film, shown = [], ...rest } = request
  const asked = { ...rest, reader: 'public' as const }
  if (!ofTheCasa(group, asked.attendees))
    return yield* engineError(
      'invalid_usage',
      'Os Presentes são da Casa e têm o perfil aberto neste aparelho.',
    )
  const limit = yield* groupLimit(asked.attendees)
  const filters = limit ? { maxAgeRating: limit.maxRating } : {}
  if (film !== undefined)
    return {
      tiles: (yield* expandSeed({
        ...asked,
        filters,
        filmId: film,
        shown,
      })).map(seedTile),
      maxPicks: SEED_PICKS_MAX,
    }
  const seen = yield* seedGrid({
    ...asked,
    filters: { ...filters, seen: 'seen' },
  })
  const { tiles } = seen.tiles.length
    ? seen
    : yield* seedGrid({ ...asked, filters })
  return { tiles: tiles.map(seedTile), maxPicks: SEED_PICKS_MAX }
})

/** A tile without its `origin`, which would say someone rated it. */
const seedTile = ({ id, title, year, newToThem }: SeedTile) => ({
  id,
  title,
  year,
  newToThem,
})

/** The Sessões of the Casa the device lists, the latest first: every open
 * one and, with `includeTold`, the last told ones. An open one names its
 * Presentes, all members this device may show, and its confirmed film
 * (#2822); `people`, the members who may be named. */
export const tvSessions = Effect.fnUntraced(function* (
  token: GroupAccess,
  includeTold = false,
) {
  const group = yield* groupMembers(token)
  const { sessions } = yield* listSessions
  const listed = sessions.filter(listedFor(group))
  const told = includeTold ? listed.filter((s) => !s.open && s.chosen) : []
  return {
    sessions: yield* withOpenWords([
      ...listed.filter((s) => s.open),
      ...told.slice(0, LISTED),
    ]),
    people: namedMembers(group),
  }
})
