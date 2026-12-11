// `recomendar` in full (`comandos/recomendar.py` `executar`): without
// `session` it opens a Session (`open.ts`); with it, it redoes the
// Recomendação of an open Session (`sessao.refazer`, #45).
//
// A refazer keeps the same file. The previous version goes to the end of
// `versions` (oldest first), with what the Dono swapped from it; the top of
// the frontmatter gets the new request and list, and the body only the new
// Recomendação. A refazer always regenerates: without `keep` no film stays,
// but the "novo" mark and `dropped` still say what came in and what left.
// The Restrições the current version stored carry over where their file
// says so (`inherit`, the similar's references), and a new request that
// replaces the whole list (`replacesList`) ignores `keep`, with a warning.
// So does a request with other Climas than the current version's (#179):
// a Clima only pulls the order, so keeping the screen would keep it all.

import { Effect } from 'effect'
import { compareTuple } from '../compat/compare.ts'
import { DataStore } from '../data/DataStore.ts'
import type { GitError } from '../data/git.ts'
import { checkOpenSessionsQuota } from '../data/limits.ts'
import { syncAttendeesTrakt } from '../imports/trakt-sync.ts'
import {
  isMapping,
  isSequence,
  pyStrValue,
  pyTruthy,
  yamlToJson,
  type YamlMapping,
  type YamlValue,
} from '../data/yaml.ts'
import { resolveAttendees } from '../recommendation/attendees.ts'
import type {
  Constraint,
  StoredConstraint,
} from '../recommendation/constraints.ts'
import {
  constraintLabel,
  inheritConstraints,
  readConstraints,
  replacingList,
} from '../recommendation/constraints/index.ts'
import {
  requestIds,
  swappedNow,
} from '../recommendation/constraints/out-of-session.ts'
import { prepareRegenerate, type Regenerate } from '../recommendation/kept.ts'
import { withNominated, type Nomination } from '../recommendation/nomination.ts'
import { resolveMoods } from '../recommendation/moods.ts'
import {
  resolvePanel,
  withoutRetired,
  type Panel,
} from '../recommendation/panel.ts'
import {
  nominationRefusalsRequest,
  rankRequest,
  requestCount,
  type Recommendation,
} from '../recommendation/recommend.ts'
import type { EngineServices } from '../runtime/Engine.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import type { Environment } from '../runtime/Environment.ts'
import { Owner } from '../runtime/Owner.ts'
import { sharedRead } from '../runtime/ResultCache.ts'
import { Run } from '../runtime/Run.ts'
import { Sqlite, type Connection, type SqliteError } from '../sqlite/Sqlite.ts'
import { attendingOwner } from './attending-owner.ts'
import { recordBetMarks } from './bet-record.ts'
import { syncSession } from './database.ts'
import { sessionOwner } from './feedback.ts'
import {
  currentVersion,
  isOpen,
  readSession,
  sessionBody,
  sessionRelative,
  shownFilms,
  VERSION_EXTRAS,
  writeSession,
} from './file.ts'
import {
  authorFor,
  nextSessionId,
  openSession,
  recommendationFields,
  requestOwners,
  sessionContext,
  storedKind,
  type RecommendSessionRequest,
  type SessionRecommendation,
  type SessionRef,
} from './open.ts'
import {
  checkNominator,
  replacingHers,
  setNominations,
  storedNominations,
} from './nominations.ts'
import { seeAttendeeOptions } from './attendee-options.ts'
import { withHousehold } from './household.ts'
import { childForGroup, withPresentChild } from './present-child.ts'
import { reusableSession, type ReusedSession } from './reuse.ts'
import { readRefillComments, refillConstraints } from './refill-comments.ts'
import { sessionRedoRequest } from './redo-request.ts'
import { shortfallOf } from './shortfall.ts'
import { yesFromEveryVoter } from './votes.ts'
import { versionWarnings } from './warnings.ts'
import { withHouseholdCollection } from './household-collection.ts'

/** An edit of a version that is no longer the current one. */
const STALE_EDIT = 'a Sessão mudou; tente de novo'

/** The Session's frontmatter, or an error if it does not exist or already
 * has Feedback (`conferir_aberta`). */
export const openSessionFront = (
  id: string,
): Effect.Effect<YamlMapping, EngineError, Environment | DataStore> =>
  Effect.gen(function* () {
    const { frontmatter } = yield* readSession(id)
    if (!isOpen(frontmatter))
      return yield* engineError(
        'closed_session',
        `a Sessão ${id} já tem Feedback; recomende sem --sessao para abrir outra`,
      )
    return frontmatter
  })

/** The Casa the Session is of (`household:`, #489), whose Lista da Casa
 * pulls the order of each redo (#502) and whose Sessions make its
 * Satisfação window (#492). */
const householdOf = (front: YamlMapping): { readonly household?: string } => {
  const stored = front.get('household')
  return typeof stored === 'string' && stored !== ''
    ? { household: stored }
    : {}
}

/** The Restrições the current version stored (`context.constraints`). */
/** The Dono's words the current version kept: a refazer without words of
 * its own carries them on, so the Cartaz keeps her note (#277). */
const storedRequest = (front: YamlMapping): string | null => {
  const context = front.get('context')
  const request =
    pyTruthy(context) && isMapping(context) ? context.get('request') : undefined
  return request !== undefined && pyTruthy(request) ? pyStrValue(request) : null
}

export const storedIn = (
  front: YamlMapping,
): ReadonlyArray<StoredConstraint> => {
  const context = front.get('context')
  const list =
    pyTruthy(context) && isMapping(context)
      ? context.get('constraints')
      : undefined
  return pyTruthy(list) && isSequence(list)
    ? list.filter(isMapping).map((item) => yamlToJson(item) as StoredConstraint)
    : []
}

const idsOf = (value: YamlValue | undefined): string[] =>
  pyTruthy(value) && isSequence(value) ? value.map((v) => pyStrValue(v)) : []

/** Whether `asked` are other Climas than the current version's: by name,
 * in any order or case. */
const otherMoods = (
  front: YamlMapping,
  asked: ReadonlyArray<string> | undefined,
): Effect.Effect<boolean, EngineError, Environment> =>
  Effect.gen(function* () {
    const context = front.get('context')
    const stored = isMapping(context) ? context.get('moods') : undefined
    const before = new Set(idsOf(stored))
    const names = (yield* resolveMoods(asked ?? [])).moods.map((m) => m.name)
    return names.length !== before.size || names.some((n) => !before.has(n))
  })

/** The Painel's steps the current version kept (#481), off the default. */
const storedPanel = (front: YamlMapping): Panel => {
  const context = front.get('context')
  const panel = isMapping(context) ? context.get('panel') : undefined
  return panel !== undefined && pyTruthy(panel) && isMapping(panel)
    ? withoutRetired(yamlToJson(panel) as Panel)
    : {}
}

/** Whether `asked` is another Painel than the current version's: the steps
 * off the default, slider by slider. */
const otherPanel = (
  front: YamlMapping,
  asked: Panel | undefined,
): Effect.Effect<boolean, EngineError, Environment> =>
  Effect.gen(function* () {
    const before: Readonly<Record<string, unknown>> = storedPanel(front)
    const { steps } = yield* resolvePanel(asked)
    const now: Readonly<Record<string, unknown>> = steps
    const names = new Set([...Object.keys(before), ...Object.keys(now)])
    return [...names].some((name) => before[name] !== now[name])
  })

/** The frontmatter after the refazer: the version that leaves goes to the
 * end of `versions`, and the top gets the new request and list. Returns
 * the new version's number. */
const redoFront = (
  front: Map<string, YamlValue>,
  input: {
    readonly recommendation: Recommendation
    readonly context: YamlValue
    readonly swapped: ReadonlySet<string>
    readonly explicitSwaps: ReadonlyArray<string>
    readonly owner: string | undefined
    readonly today: string
    readonly nominations: ReadonlyArray<Nomination> | undefined
  },
): number => {
  const { recommendation, context, swapped, explicitSwaps, owner, today } =
    input
  if (input.nominations !== undefined) {
    const refused = new Set(
      (recommendation.refusedNominations ?? []).map((n) => n.id),
    )
    setNominations(
      front,
      input.nominations.filter((n) => !refused.has(n.film)),
    )
  }
  const previousSwaps = idsOf(front.get('swapped'))
  const [explicitSwap] = explicitSwaps
  if (owner !== undefined && explicitSwap && explicitSwaps.length === 1)
    recordBetMarks(front, [
      {
        person: owner,
        film: explicitSwap,
        kind: 'swapped',
        rating: null,
        date: today,
      },
    ])
  if (swapped.size > 0)
    front.set(
      'swapped',
      [...new Set([...previousSwaps, ...swapped])].sort((a, b) =>
        compareTuple([a], [b]),
      ),
    )
  const earlier = front.get('versions')
  const versions = [
    ...(pyTruthy(earlier) && isSequence(earlier) ? earlier : []),
    currentVersion(front),
  ]
  for (const field of VERSION_EXTRAS) front.delete(field)
  front.delete('refill_comments')
  for (const [key, value] of recommendationFields(recommendation, context))
    front.set(key, value)
  front.set('redone_on', today)
  front.set('versions', versions)
  return versions.length + 1
}

/** Puts the new Recomendação in an open Session, in the same file
 * (`sessao.refazer`): the version that leaves goes to the end of
 * `versions`, with `swapped` added to its own (what the Dono swapped from
 * its screen); the body has only the new Recomendação. The id does not
 * change, even when the Presentes do. */
export const redoSession = (
  id: string,
  recommendation: Recommendation,
  context: YamlValue,
  swapped: ReadonlySet<string>,
  explicitSwaps: ReadonlyArray<string>,
  expectedVersion?: number,
  nominations?: ReadonlyArray<Nomination>,
): Effect.Effect<
  SessionRef,
  EngineError | SqliteError | GitError,
  EngineServices | Run
> =>
  Effect.gen(function* () {
    const { today } = yield* Run
    const writer = yield* DataStore
    const owner = yield* sessionOwner(id)
    const author = yield* authorFor(owner)
    return yield* writer.transaction(
      { author, message: `redo session ${id}` },
      (db) =>
        Effect.gen(function* () {
          const read = yield* openSessionFront(id)
          if (
            expectedVersion !== undefined &&
            versionNumber(read) !== expectedVersion
          )
            return yield* engineError('invalid_usage', STALE_EDIT)
          const front = new Map<string, YamlValue>(read)
          const names = new Map(
            (yield* db.all('SELECT slug, nome FROM pessoas ORDER BY slug')).map(
              (row) => [String(row['slug']), String(row['nome'])],
            ),
          )
          const version = redoFront(front, {
            recommendation,
            context,
            swapped,
            explicitSwaps,
            owner,
            today,
            nominations,
          })
          yield* syncSession(db, id, front)
          yield* writeSession(
            id,
            front,
            sessionBody(recommendation.films, names),
          )
          return { id, file: sessionRelative(id), version }
        }),
    )
  })

/** The Restrições a request asks, its own and the ones it reads. */
const readAsked = (from: RecommendSessionRequest) =>
  Effect.map(readConstraints(from), (asked) => [
    ...asked,
    ...(from.constraints ?? []),
  ])

/** What a refazer regenerates from the open Session. A request that
 * replaces the whole list, or with other Climas, ignores `keep`, with a
 * warning, and its Restrições are read again without it. */
const prepareRedo = (
  front: YamlMapping,
  start: {
    readonly keep: ReadonlyArray<string>
    readonly bringBack: ReadonlyArray<string>
    readonly asking: RecommendSessionRequest
    readonly asked: ReadonlyArray<Constraint>
    readonly expectedVersion: number | undefined
    readonly nominations: ReadonlyArray<Nomination>
  },
) =>
  Effect.gen(function* () {
    let { keep, asking, asked } = start
    const warnings: string[] = []
    // A refazer always regenerates: without `keep` no film stays, but the
    // "novo" mark and `dropped` still say what came in and what left.
    let replacing: Constraint | undefined = replacingList(
      asked,
      storedIn(front),
    )[0]
    const newMood = yield* otherMoods(front, asking.moods)
    const newPanel = yield* otherPanel(front, asking.panel)
    if ((replacing !== undefined || newMood || newPanel) && keep.length > 0) {
      const why =
        replacing !== undefined
          ? (constraintLabel(replacing.stored()) ?? '')
          : newMood
            ? 'o Clima novo'
            : 'o Painel novo'
      warnings.push(
        `--manter ${keep.join(',')}: ignorado, ${why} troca a lista inteira`,
      )
      keep = []
      asking = { ...asking, keep: undefined }
      asked = yield* readAsked(asking)
      const name = replacing?.name
      replacing = asked.find((c) => c.name === name)
    }
    const swapped = swappedNow(
      currentVersion(front),
      keep,
      requestIds(asking.swap),
    )
    const prepared = prepareRegenerate(front, {
      keep,
      swapped,
      replacing,
      newMood,
      bringBack: start.bringBack,
      newPanel,
      nominations: start.nominations,
    })
    warnings.push(...prepared.warnings)
    return { asking, asked, regenerate: prepared.regenerate, warnings }
  })

/** The Mantidos every voter said yes to, when the refazer adds a tag
 * Restrição the current version did not have (#537): it does not take
 * them. */
const sparedKept = (
  front: YamlMapping,
  keep: ReadonlyArray<string>,
  asked: ReadonlyArray<Constraint>,
): ReadonlyArray<string> => {
  const before = new Set(storedIn(front).map((s) => s.name))
  if (!asked.some((c) => c.byTag && !before.has(c.name))) return []
  const yes = yesFromEveryVoter(front)
  return keep.filter((id) => yes.has(id))
}

/** The films to bring back (#538) that are not on the current screen. */
const newOnScreen = (
  front: YamlMapping,
  bringBack: ReadonlyArray<string> | undefined,
): ReadonlyArray<string> => {
  const screen = new Set(shownFilms(currentVersion(front)).map((f) => f.id))
  return [...new Set(bringBack ?? [])].filter((id) => !screen.has(id))
}

/** How many films the current version shows: a refazer without a count
 * keeps it (map #355), so swapping 4 of 9 gives back 9. */
const sizeOf = (front: YamlMapping): number | undefined => {
  const films = front.get('recommendation')
  return isSequence(films) && films.length > 0 ? films.length : undefined
}

/** The request as the Session asks it: with the Restrições its current
 * version passes on and, in a refazer, what it regenerates. */
const sessionRequest = (
  request: RecommendSessionRequest,
  session: string | undefined,
  keep: ReadonlyArray<string>,
  expectedVersion: number | undefined,
  today: string,
): Effect.Effect<
  {
    readonly nominations?: ReadonlyArray<Nomination>
    readonly asking: RecommendSessionRequest
    readonly asked: ReadonlyArray<Constraint>
    readonly regenerate: Regenerate | undefined
    readonly warnings: ReadonlyArray<string>
    readonly refillMoods?: ReadonlyArray<string>
    readonly refillOnly?: ReadonlyArray<Constraint>
  },
  EngineError | SqliteError,
  EngineServices
> =>
  Effect.gen(function* () {
    if (session === undefined) {
      // "Só filmes que ninguém viu" is on unless the Dono turns it off (#996).
      const asking = { ...request, unseen: request.unseen ?? true }
      return {
        asking,
        asked: yield* readAsked(asking),
        regenerate: undefined,
        warnings: [],
      }
    }
    const front = yield* openSessionFront(session)
    const kind = storedKind(front.get('context'))
    if (request.kind !== undefined && request.kind !== kind)
      return yield* engineError(
        'invalid_usage',
        kind === 'show'
          ? 'esta Sessão é de séries: para filmes, abra outra Sessão'
          : 'esta Sessão é de filmes: para séries, abra outra Sessão',
      )
    const nominations = yield* nominationsOf(front, request.nominate, today)
    const back = newOnScreen(front, request.bringBack)
    const size = request.count ?? sizeOf(front)
    const asking = inheritConstraints(
      {
        ...request,
        request: request.request ?? storedRequest(front),
        ...householdOf(front),
        count: size === undefined ? size : size + back.length,
        // A refazer keeps the list's kind (#512).
        kind,
        ...(back.length > 0 && {
          exceptions: [...(request.exceptions ?? []), ...back],
        }),
        // A refazer without a Painel keeps the version's (#481).
        panel: request.panel ?? storedPanel(front),
      },
      storedIn(front),
    )
    const spared = sparedKept(front, keep, yield* readAsked(asking))
    const askingSpared =
      spared.length > 0 ? { ...asking, sparedKept: spared } : asking
    const asked = yield* readAsked(askingSpared)
    const redo = yield* prepareRedo(front, {
      keep,
      bringBack: back,
      asking: askingSpared,
      asked,
      expectedVersion,
      nominations,
    })
    const comments = request.refillComments
    if (!comments?.length) return { ...redo, nominations }
    const read = yield* readRefillComments(comments)
    return {
      ...redo,
      nominations,
      refillMoods: read.moods ?? [],
      refillOnly: yield* refillConstraints(read, redo.regenerate),
    }
  })

/** The Session's open nominations, with `nominate`'s in place of hers. */
const nominationsOf = (
  front: YamlMapping,
  nominate: RecommendSessionRequest['nominate'],
  date: string,
) =>
  Effect.gen(function* () {
    const stored = storedNominations(front)
    if (nominate === undefined) return stored
    yield* checkNominator(front, nominate.person)
    return replacingHers(stored, { ...nominate, date })
  })

/** Refused when the film `nominate` puts forward did not enter (#506). */
const refuseNomination = (
  nominate: RecommendSessionRequest['nominate'],
  recommendation: Recommendation,
) => {
  const refused = recommendation.refusedNominations?.find(
    (n) => n.id === nominate?.film,
  )
  return refused === undefined
    ? Effect.void
    : engineError('invalid_usage', refused.reason, 'nomination_refused')
}

/** The request's `keep` and `session`, refused when they do not go
 * together; a new Session within the Conta's quota (#527), before the
 * work. */
const checkSessionRequest = (request: RecommendSessionRequest) =>
  Effect.gen(function* () {
    const keep = requestIds(request.keep)
    if (keep.length > 0 && !request.session)
      return yield* engineError(
        'invalid_usage',
        '--manter só vale com --sessao: são os filmes da versão anterior que ficam',
      )
    const session = request.session || undefined
    if (request.nominate !== undefined && session === undefined)
      return yield* engineError(
        'invalid_usage',
        'só se indica filme para uma Sessão aberta',
      )
    if (session === undefined) yield* checkOpenSessionsQuota
    return { keep, session }
  })

/** The Session's id for the Aposta's draws (#178): the one redone, or an
 * open one the request repeats (#547, handed to `found`), or a new one. */
const sessionIdOf =
  (
    session: string | undefined,
    asking: RecommendSessionRequest,
    found: (reused: ReusedSession | undefined) => void,
  ) =>
  (db: Connection, attendees: ReadonlyArray<string>) =>
    session !== undefined
      ? Effect.succeed(session)
      : Effect.gen(function* () {
          const reused = yield* reusableSession({
            owner: (yield* requestOwners(db))[0] ?? null,
            attendees,
            request: asking.request || null,
            rule: asking.rule ?? (asking.by ? 'by' : 'default'),
          })
          found(reused)
          return reused?.id ?? (yield* nextSessionId(db, attendees))
        })

/** The request `given` with its Casa (#489), the Casa's Coleção (#656)
 * and the child among the Presentes (#1116), read from `front`, the open
 * Session's, which a redo reads when not given. */
const householdRequest = (
  given: RecommendSessionRequest,
  front?: YamlMapping,
) =>
  Effect.gen(function* () {
    const fromHousehold = yield* withHousehold(given)
    const { household } = fromHousehold
    const request = yield* withPresentChild(
      yield* withHouseholdCollection(fromHousehold.request, household?.slug),
      front ??
        (given.session ? yield* openSessionFront(given.session) : undefined),
    )
    return { household, request }
  })

type SessionAsk = Effect.Success<ReturnType<typeof sessionRequest>>

/** The ranked list of the request the Session asks, with the Session an
 * open repeats (#547), if any. */
const rankingOf = (
  ask: Pick<
    SessionAsk,
    'asking' | 'asked' | 'regenerate' | 'refillMoods' | 'refillOnly'
  >,
  household: string | undefined,
  count: number,
  session: string | undefined,
) =>
  Effect.gen(function* () {
    const { asking, asked, regenerate, refillMoods, refillOnly } = ask
    // An open that repeats a Session returns it (#547), so it draws as
    // that Session did.
    let reused: ReusedSession | undefined
    // The Aposta's draws come from the Session id (#178).
    const ranked = yield* rankRequest(
      {
        ...asking,
        // The Casa by its slug; a redo carries its Session's.
        ...(household !== undefined && { household }),
        ...(refillMoods !== undefined && { refillMoods }),
        relax: true,
        directorCap: true,
        recordRemoved: true,
      },
      count,
      refillOnly === undefined ? asked : [...asked, ...refillOnly],
      regenerate,
      sessionIdOf(session, asking, (found) => {
        reused = found
      }),
    )
    return { ranked, reused: reused as ReusedSession | undefined }
  })

/** The Recomendação of `given` before anything is written: the request as
 * the Session reads it and the ranked list. A new Session reads the
 * Presentes' Trakt first (#269), but not in a dry run (`dry`), which writes
 * nothing; its list is shared with the open that follows on the same data
 * (#1583), so the Aposta draws from the same Session id. */
const rankInSession = (
  given: RecommendSessionRequest,
  expectedVersion: number | undefined,
  dry: boolean,
) =>
  Effect.gen(function* () {
    const { household, request } = yield* householdRequest(given)
    const requested = yield* requestCount(request)
    const { keep, session } = yield* checkSessionRequest(request)
    if (dry && session !== undefined)
      return yield* engineError(
        'invalid_usage',
        'só se prepara a Recomendação de uma Sessão nova',
      )
    const { today } = yield* Run
    const synced =
      session === undefined && !dry
        ? yield* syncedTrakt(request.attendees ?? [])
        : []
    const ask = yield* sessionRequest(
      request,
      session,
      keep,
      expectedVersion,
      today,
    )
    const count = ask.asking.count ?? requested
    const ranking = rankingOf(ask, household?.slug, count, session)
    const { ranked, reused } =
      session === undefined
        ? yield* sharedRead('openSession', request, ranking)
        : yield* ranking
    return {
      ...ask,
      request,
      household,
      session,
      synced,
      count,
      ranked,
      reused,
    }
  })

/** The warnings of reading the Presentes' Trakt before a new Session
 * (#269), signed by the Dono logado. */
const syncedTrakt = (attendees: ReadonlyArray<string>) =>
  Effect.gen(function* () {
    return yield* syncAttendeesTrakt(
      attendees,
      yield* authorFor((yield* Owner) ?? undefined),
    )
  })

/** `recomendar`: the Recomendação, and the Session it opens or, with
 * `session`, redoes. */
const recommendInSession = (
  given: RecommendSessionRequest,
  expectedVersion?: number,
): Effect.Effect<
  SessionRecommendation,
  EngineError | SqliteError | GitError,
  EngineServices | Run
> =>
  Effect.gen(function* () {
    const {
      request,
      household,
      session,
      synced,
      asking,
      asked,
      regenerate,
      warnings,
      nominations,
      count,
      ranked: rankedWithRelaxed,
      reused,
    } = yield* rankInSession(given, expectedVersion, false)
    const { relaxed, ...ranked } = rankedWithRelaxed
    yield* refuseNomination(request.nominate, ranked)
    const shortfall = shortfallOf(ranked, count, relaxed)
    const recommendation: Omit<SessionRecommendation, 'session'> = {
      ...ranked,
      warnings: [...synced, ...warnings, ...ranked.warnings],
      ...(shortfall && { shortfall }),
    }
    const context = sessionContext(
      asking.request || null,
      recommendation.moods,
      asked,
      asking.kind,
      recommendation.panel,
      recommendation.settings,
    )
    // The version keeps only the Recomendação's own warnings (#550).
    const stored = {
      ...recommendation,
      warnings: versionWarnings(ranked.warnings),
    }
    const ref =
      session !== undefined && regenerate !== undefined
        ? yield* redoSession(
            session,
            stored,
            context,
            regenerate.swapped,
            requestIds(asking.swap),
            expectedVersion,
            nominations,
          )
        : reused?.versioned
          ? yield* currentRef(reused.id)
          : yield* openSession(stored, context, household?.slug, reused?.id)
    return { ...recommendation, session: ref, ...(reused && { reused: true }) }
  })

export const recommendSession = (request: RecommendSessionRequest) =>
  Effect.andThen(seeAttendeeOptions, recommendInSession(request))

/** The Recomendação `recommendSession` would open for `request`, computed
 * now and written nowhere (#1583): no Session file, no Convite, no Trakt
 * read. The open that follows with the same request on the same data takes
 * this list (or waits for it, if it is still being computed) instead of
 * computing another. Only a new Session is prepared. */
export const prepareSession = (request: RecommendSessionRequest) =>
  Effect.andThen(
    seeAttendeeOptions,
    Effect.map(rankInSession(request, undefined, true), ({ ranked }) => ({
      films: ranked.films.length,
    })),
  )

/** The number of the Session's current version. */
const versionNumber = (front: YamlMapping): number =>
  Number(yamlToJson(currentVersion(front).get('version') ?? null))

/** Where open Session `id` is now: its current version, unchanged. */
const currentRef = (id: string) =>
  Effect.map(openSessionFront(id), (front): SessionRef => ({
    id,
    file: sessionRelative(id),
    version: versionNumber(front),
  }))

/** Redoes open Session `id` (`request.session`) as an edit of it (map
 * #369): only a Dono among its Presentes edits, each Mantido stays at its
 * own number, and the redo refuses when the Session is no longer at
 * `version` (the current one, by default). */
export const editSession = (
  front: YamlMapping,
  request: RecommendSessionRequest,
  version: number = versionNumber(front),
) =>
  Effect.gen(function* () {
    yield* attendingOwner(front, 'editar')
    if (version !== versionNumber(front))
      return yield* engineError('invalid_usage', STALE_EDIT)
    return yield* recommendInSession(request, version)
  })

/** Recommends for a new group, keeping every film on the current screen
 * that still passes. Only a Dono of the current group may edit it. */
export const editSessionAttendees = (
  id: string,
  people: ReadonlyArray<string>,
) =>
  Effect.gen(function* () {
    yield* seeAttendeeOptions
    const front = yield* openSessionFront(id)
    yield* attendingOwner(front, 'editar')
    if (people.length === 0)
      return yield* engineError(
        'invalid_usage',
        'informe pelo menos um Presente',
      )
    return yield* redoWithAttendees(id, front, people)
  })

/** Redoes open Session `id` (whose frontmatter is `front`) for the group
 * `people`, keeping every film on the current screen that still passes,
 * each at its own number. Who may ask is the caller's to check: a Dono
 * editing the Presentes, or a guest joining by the link (#399). */
export const redoWithAttendees = (
  id: string,
  front: YamlMapping,
  people: ReadonlyArray<string>,
) =>
  Effect.gen(function* () {
    const request = yield* sessionRedoRequest(id)
    const group = yield* forGroup(request, people)
    const child = yield* childForGroup(request.child, group.attendees)
    return yield* redoKeepingScreen(id, front, {
      ...group,
      ...(child !== undefined && { child }),
    })
  })

/** Redoes open Session `id` (whose frontmatter is `front`) with the
 * request its current version asked, `more` over it, keeping every film
 * on the screen that still passes, each at its own number. */
export const redoKeepingScreen = (
  id: string,
  front: YamlMapping,
  more: Partial<RecommendSessionRequest>,
) =>
  Effect.gen(function* () {
    const request = yield* sessionRedoRequest(id)
    return yield* recommendInSession(
      {
        ...request,
        ...more,
        keep: shownFilms(currentVersion(front)).map((film) => film.id),
      },
      versionNumber(front),
    )
  })

/** Why each of `films` would not enter open Session `id` if `person`
 * nominated it (#1077): the redo `redoKeepingScreen` would make, up to the
 * kept films' removals, with every film as hers at once. Nothing is
 * written; a film that would enter is not in the answer. */
export const nominationRefusalsFor = (
  id: string,
  front: YamlMapping,
  person: string,
  films: ReadonlyArray<string>,
) =>
  Effect.gen(function* () {
    const [first] = films
    if (first === undefined) return []
    const base = yield* sessionRedoRequest(id)
    const { household, request } = yield* householdRequest(
      {
        ...base,
        keep: shownFilms(currentVersion(front)).map((film) => film.id),
        nominate: { person, film: first },
      },
      front,
    )
    const requested = yield* requestCount(request)
    const { keep, session } = yield* checkSessionRequest(request)
    const { today } = yield* Run
    const { asking, asked, regenerate, refillOnly } = yield* sessionRequest(
      request,
      session,
      keep,
      undefined,
      today,
    )
    if (regenerate === undefined) return []
    const nominated = new Map(regenerate.nominated)
    for (const film of films)
      nominated.set(film, [
        ...(nominated.get(film) ?? []).filter((p) => p !== person),
        person,
      ])
    const refused = yield* nominationRefusalsRequest(
      {
        ...asking,
        ...(household !== undefined && { household: household.slug }),
        relax: true,
      },
      asking.count ?? requested,
      refillOnly === undefined ? asked : [...asked, ...refillOnly],
      {
        ...regenerate,
        positions: withNominated(regenerate.positions, films),
        nominated,
      },
    )
    const wanted = new Set(films)
    return refused.filter((n) => wanted.has(n.id))
  })

/** The Presentes and the Regra of `request` for the group `people`: "de
 * fulano" with fulano gone falls back to the default Regra. */
export const forGroup = (
  request: Pick<RecommendSessionRequest, 'rule' | 'by'>,
  people: ReadonlyArray<string>,
) =>
  Effect.gen(function* () {
    const attendees = yield* (yield* Sqlite).read((db) =>
      resolveAttendees(db, people),
    )
    return {
      attendees,
      rule: request.rule,
      by: request.by,
      ...(request.by !== undefined &&
        !attendees.includes(request.by) && {
          rule: 'default' as const,
          by: undefined,
        }),
    }
  })
