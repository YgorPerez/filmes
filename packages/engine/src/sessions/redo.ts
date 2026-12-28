import { inReaderNames } from '../catalog/title.ts'
import {
  isDefaultNames,
  DEFAULT_TITLE_NAMES,
  NameReader,
} from '../catalog/title-names.ts'
import type { Recommendation, VotingRetry } from '../recommendation/ranking.ts'
import { Effect, Option } from 'effect'
import { readCollection } from '../households/collection-file.ts'
import { requestedHousehold } from '../households/households.ts'
import { groupLimit, stricterRating } from '../households/child-limit.ts'
import type { Household } from '../households/Household.ts'
import {
  PRESET_FIELDS,
  withoutRetired,
  type Panel,
  resolvePanel,
} from '../recommendation/programs.ts'
import {
  engineError,
  type EngineError,
  type Environment,
} from '../runtime/EngineError.ts'
import {
  type RecommendSessionRequest,
  storedKind,
  attendingOwner,
  authorFor,
  nextSessionId,
  openSession,
  OpeningTv,
  recommendationFields,
  requestOwners,
  keptConstraints,
  sessionContext,
  type SessionRecommendation,
  type SessionRef,
  seeAttendeeOptions,
} from './directory.ts'
import {
  isMapping,
  isSequence,
  pyStrValue,
  pyTruthy,
  yamlToJson,
  type YamlMapping,
  type YamlValue,
  checkOpenSessionsQuota,
} from '../data/yaml.ts'
import type {
  StoredConstraint,
  Constraint,
} from '../recommendation/constraints.ts'
import { childOff } from '../recommendation/constraints/filters.ts'
import {
  unseenOff,
  constraintLabel,
  inheritConstraints,
  readConstraints,
  replacingList,
  requestIds,
  swappedNow,
} from '../recommendation/constraints/index.ts'
import { type RuleName, resolveMoods } from '../recommendation/preferences.ts'
import {
  currentVersion,
  readSession,
  isOpen,
  sessionBody,
  sessionRelative,
  shownFilms,
  shownFront,
  VERSION_EXTRAS,
  writeSession,
  checkNominator,
  replacingHers,
  setNominations,
  storedNominations,
  reusableSession,
  type ReusedSession,
  isDeleted,
  readSessionFile,
  sessionIds,
} from './file.ts'
import { DataStore } from '../data/DataStore.ts'
import { youngestChild } from '../people/people.ts'
import { resolveAttendees } from '../recommendation/candidates.ts'
import {
  readerTitleNames,
  Sqlite,
  type Connection,
  otherReleases,
  type SqliteError,
} from '../sqlite/Sqlite.ts'
import type { OtherReleases } from '../catalog/shown-entry.ts'
import { compareTuple } from '../compat/text.ts'
import type { GitError } from '../data/git.ts'
import { syncAttendeesServices } from '../imports/service-sync.ts'
import { syncAttendeesTrakt } from '../imports/trakt.ts'
import {
  prepareRegenerate,
  type Regenerate,
  withNominated,
  type Nomination,
} from '../recommendation/kept.ts'
import {
  nominationRefusalsRequest,
  rankRequest,
  requestCount,
} from '../recommendation/recommend.ts'
import type { EngineServices } from '../runtime/Engine.ts'
import {
  listCame,
  openingStage,
  timedOpening,
} from '../runtime/OpeningClock.ts'
import {
  AccountAccess,
  Owner,
  ResultCache,
  Run,
  sharedRead,
} from '../runtime/Run.ts'
import { recordBetMarks, yesFromEveryVoter } from './votes.ts'
import { syncSession } from './facts.ts'
import { sessionOwner } from './feedback.ts'
import {
  readRefillComments,
  refillConstraints,
  shortfallOf,
  versionWarnings,
} from './shortfall.ts'

// A new Session started from a Casa (#489): the Casa's members are the Presentes when the request names none, and
// each of its defaults (the Programa fields of `presets.toml`) fills the field the request leaves out, so what the
// Dono asked wins. `householdFilled` is the app's form, already filled by the Casa's chip: the Casa is only
// recorded.

/** The request with the Casa's members and defaults where it has none. */
const fromHousehold = (
  request: RecommendSessionRequest,
  household: Household,
): RecommendSessionRequest => {
  const defaults = Object.fromEntries(
    PRESET_FIELDS.flatMap((field) =>
      request[field] === undefined && household.defaults[field] !== undefined
        ? [[field, household.defaults[field]]]
        : [],
    ),
  )
  return {
    ...request,
    ...defaults,
    attendees:
      request.attendees.length > 0 ? request.attendees : household.members,
  }
}

/** Só o que temos asked with no services of its own ("só o que temos", or
 * the Casa's default, #500) takes the Casa's, also on a form the Casa
 * already filled. A Casa with no Serviços asks for nothing, unless it has
 * a Coleção (#656): then Só o que temos is the Coleção. */
const withServices = (
  request: RecommendSessionRequest,
  household: Household,
  collection: boolean,
): RecommendSessionRequest =>
  request.onlyOurs !== undefined && request.onlyOurs.services === undefined
    ? {
        ...request,
        onlyOurs: {
          services: household.services,
          ...(collection && { household: household.slug }),
        },
      }
    : request

/** Whether the Casa's Coleção counts for a request with no services and a
 * Casa with none: only one with films in it. */
const collectionCounts = (
  request: RecommendSessionRequest,
  household: Household,
) =>
  request.onlyOurs?.services === undefined && household.services.length === 0
    ? Effect.map(readCollection(household.slug), (films) => films.length > 0)
    : Effect.succeed(false)

/** The request as the Casa it names fills it, and the Casa. */
const withHousehold = (request: RecommendSessionRequest) =>
  Effect.gen(function* () {
    if (request.household === undefined)
      return { request, household: undefined }
    if (request.session)
      return yield* engineError(
        'invalid_usage',
        'a Casa vale só ao abrir uma Sessão',
      )
    const household = yield* requestedHousehold(request.household)
    const filled = request.householdFilled
      ? request
      : fromHousehold(request, household)
    return {
      request: withServices(
        filled,
        household,
        yield* collectionCounts(filled, household),
      ),
      household,
    }
  })

// The request that redoes a Session as its current version asked: what the app's Cartaz (#114) regenerates with
// after a reply (`answerBillboard` says `regenerate`), adding only `keep`. No Python twin: in the chat, Claude
// repeats the flags itself.
//
// It reads the current version: the Presentes, the Regra, the Climas, the words, the maximum duration, the Painel's
// steps and each stored Restrição back into its request field. Four stored Restrições are not repeated, because the
// refazer brings them itself: the similar, the Série na ordem and Só o que temos (`inherit`), and the out of
// session (on with any `session`). A stored Restrição with no field (the legacy no_repeat) is left out, as the
// Cartaz's top leaves it out. The count is the size of the current Recomendação, so the screen keeps its size.

type Mutable<T> = { -readonly [K in keyof T]: T[K] }

const json = (value: YamlValue | undefined): unknown =>
  value === undefined ? undefined : yamlToJson(value)

const get = (map: YamlValue | undefined, key: string) =>
  isMapping(map) ? map.get(key) : undefined

const texts = (value: YamlValue | undefined): string[] =>
  value !== undefined && pyTruthy(value) && isSequence(value)
    ? value.map((v) => pyStrValue(v))
    : []

const numberOr = (value: unknown): number | undefined =>
  typeof value === 'number' ? value : undefined

/** One stored Restrição back into its request field. */
const fromStored = (
  request: Mutable<RecommendSessionRequest>,
  stored: StoredConstraint & Record<string, unknown>,
): void => {
  switch (stored.name) {
    case 'year':
      request.since = numberOr(stored['since'])
      request.until = numberOr(stored['until'])
      break
    case 'child':
      request.child = childOff(stored) ? false : Number(stored['age'])
      break
    case 'language':
      request.language = String(stored['language'])
      break
    case 'trigger':
      request.triggers = (stored['themes'] as unknown[]).map(String)
      break
    case 'unseen':
      request.unseen = !unseenOff(stored)
      break
    case 'min_duration':
      request.minDuration = Number(stored['min_minutes'])
      break
    case 'no_slow':
      request.noSlow = true
      break
    case 'no_violence':
      request.noViolence = true
      break
    case 'no_sad':
      request.noSad = true
      break
    case 'no_mood':
      request.noMoods = (stored['moods'] as unknown[]).map(String)
      break
    case 'only_mood':
      request.onlyMoods = (stored['moods'] as unknown[]).map(String)
      break
    case 'tag':
      request.tags = (stored['tags'] as unknown[]).map(String)
      break
    case 'only_tag':
      request.onlyTags = (stored['tags'] as unknown[]).map(String)
      break
    case 'min_rating':
      request.minRating = Number(stored['rating'])
      break
    case 'min_votes':
      request.minVotes = Number(stored['votes'])
      break
    case 'watchlist_only':
      request.watchlistOnly = true
      break
    case 'anime':
      request.anime = true
      break
  }
}

/** The request a version of a Session asked (its Presentes, Regra,
 * Climas, words, duration, kind, Painel and stored Restrições), without
 * the Session. */
export const versionRequest = (
  version: YamlMapping,
): Mutable<RecommendSessionRequest> => {
  const context = version.get('context')
  const rule = version.get('rule')
  const request: Mutable<RecommendSessionRequest> = {
    attendees: texts(version.get('attendees')),
    moods: texts(get(context, 'moods')),
  }
  const name = json(get(rule, 'name'))
  if (name === 'average' || name === 'by') request.rule = name as RuleName
  if (name === 'by') request.by = String(json(get(rule, 'person')))
  const films = version.get('recommendation')
  if (isSequence(films) && films.length > 0) request.count = films.length
  const words = json(get(context, 'request'))
  if (typeof words === 'string') request.request = words
  const max = numberOr(json(get(context, 'max_duration')))
  if (max !== undefined) request.maxDuration = max
  if (storedKind(context) === 'show') request.kind = 'show'
  const panel = json(get(context, 'panel'))
  if (typeof panel === 'object' && panel !== null && !Array.isArray(panel))
    request.panel = withoutRetired(panel as Panel)
  const stored = json(get(context, 'constraints'))
  for (const item of Array.isArray(stored) ? stored : [])
    fromStored(request, item as StoredConstraint & Record<string, unknown>)
  return request
}

/** The request that redoes Session `id` as its current version asked;
 * `keep` and `swap` are the caller's. */
export const sessionRedoRequest = (
  id: string,
): Effect.Effect<
  RecommendSessionRequest,
  EngineError,
  Environment | DataStore
> =>
  Effect.gen(function* () {
    const { frontmatter } = yield* readSession(id)
    return { ...versionRequest(currentVersion(frontmatter)), session: id }
  })

// A child among the Presentes turns on the `child` Restrição by itself (#1116, map #1070): when the request says
// nothing of a child, the Session takes the youngest Presente who is a child (`birth_year:` on her file,
// `people/child-age.ts`) and asks `child` with her age. A request that sets `child` itself wins, `false` too: that
// is the Dono turning it off for the night, which the version stores and every refazer keeps. The MCP's
// `recommend`, the app's Nova Sessão and every refazer go through here, so the rule is the same everywhere.

/** `request` with the `child` its Presentes ask: the youngest child's age
 * when the request says nothing and, in a refazer (`front`, the Session
 * redone), its current version did not turn it off. */
const withPresentChild = <R extends RecommendSessionRequest>(
  request: R,
  front: YamlMapping | undefined,
) =>
  Effect.gen(function* () {
    if (request.child !== undefined) return request
    const current =
      front === undefined ? undefined : versionRequest(currentVersion(front))
    if (current?.child === false) return { ...request, child: false as const }
    const names = request.attendees ?? current?.attendees ?? []
    const slugs = yield* (yield* Sqlite).read((db) =>
      resolveAttendees(db, names),
    )
    const youngest = yield* youngestChild(slugs)
    return youngest === null ? request : { ...request, child: youngest.age }
  })

/** For Editar Presentes (#371): a refazer's `child` with the group
 * `people` now. A child who comes in younger than the age asked brings
 * it down to hers; off stays off, and with nothing asked the refazer
 * takes the youngest itself (`withPresentChild`). */
const childForGroup = (
  child: number | false | undefined,
  people: ReadonlyArray<string>,
) =>
  Effect.gen(function* () {
    if (typeof child !== 'number') return child
    const youngest = yield* youngestChild(people)
    return youngest === null ? child : Math.min(child, youngest.age)
  })

// Só o que temos in a Session of a Casa (#656): the Casa's Coleção counts too. A Session opened from a Casa, or a
// refazer of one (`household:` in its file), fills the Restrição's `household` when the request asks for Só o que
// temos without one; `services: []`, which turns it off, stays off. A `household` the request names is checked like
// the Session's own: a Casa the Dono is not in does not exist (`unknown_household`).

/** The slug of the Casa the Session started from, if any. */
const sessionHouseholdSlug = (session: string) =>
  Effect.map(readSession(session), ({ frontmatter }) => {
    const household = isMapping(frontmatter)
      ? frontmatter.get('household')
      : undefined
    return typeof household === 'string' && household !== ''
      ? household
      : undefined
  })

/** The request with the Casa whose Coleção Só o que temos reads. */
const withHouseholdCollection = (
  request: RecommendSessionRequest,
  household: string | undefined,
) =>
  Effect.gen(function* () {
    const asked = request.onlyOurs
    if (asked === undefined) return request
    if (asked.household !== undefined) {
      const named = yield* requestedHousehold(asked.household)
      return { ...request, onlyOurs: { ...asked, household: named.slug } }
    }
    if (asked.services?.length === 0) return request
    const slug =
      household ??
      (request.session
        ? yield* sessionHouseholdSlug(request.session)
        : undefined)
    return slug === undefined
      ? request
      : { ...request, onlyOurs: { ...asked, household: slug } }
  })

// `recomendar` in full (`comandos/recomendar.py` `executar`): without `session` it opens a Session (`open.ts`);
// with it, it redoes the Recomendação of an open Session (`sessao.refazer`, #45).
//
// A refazer keeps the same file. The previous version goes to the end of `versions` (oldest first), with what the
// Dono swapped from it; the top of the frontmatter gets the new request and list, and the body only the new
// Recomendação. A refazer always regenerates: without `keep` no film stays, but the "novo" mark and `dropped` still
// say what came in and what left. The Restrições the current version stored carry over where their file says so
// (`inherit`, the similar's references), and a new request that replaces the whole list (`replacesList`) ignores
// `keep`, with a warning. So does a request with other Climas than the current version's (#179): a Clima only pulls
// the order, so keeping the screen would keep it all.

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
    if (key !== 'voting_deck' || !front.has('shared_turn'))
      front.set(key, value)
  front.set('redone_on', today)
  front.set('versions', versions)
  return versions.length + 1
}

/** The swapped films under the ids the version that leaves has them on its screen (#3377). */
const onItsScreen = (
  { same }: OtherReleases,
  front: YamlMapping,
  swapped: ReadonlySet<string>,
) => {
  const screen = shownFilms(currentVersion(front)).map((film) => film.id)
  return new Set(
    [...swapped].flatMap((film) => {
      const ids = screen.filter((id) => same(id, film))
      return ids.length === 0 ? [film] : ids
    }),
  )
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
            swapped: onItsScreen(db.releases(), read, swapped),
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

/** In a child's profile that someone else opened (#3677), no more than she
 * may see. Asked by herself or by a Dono beside her, a Session keeps its
 * request: the child mode of the group (#1116) only suggests. */
const withinProfile = (request: RecommendSessionRequest) =>
  Effect.gen(function* () {
    const access = yield* AccountAccess
    const limit = access?.borrowed ? yield* groupLimit([access.self]) : null
    if (!limit) return request
    const maxAgeRating = stricterRating(
      request.filters?.maxAgeRating,
      limit.maxRating,
    )
    return { ...request, filters: { ...request.filters, maxAgeRating } }
  })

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
  EngineServices | Run
> =>
  Effect.gen(function* () {
    if (session === undefined) {
      // "Só filmes que ninguém viu" is on unless the Dono turns it off (#996).
      const asking = yield* withinProfile({
        ...request,
        unseen: request.unseen ?? true,
      })
      return {
        asking,
        asked: yield* readAsked(asking),
        regenerate: undefined,
        warnings: [],
      }
    }
    const front = shownFront(
      yield* otherReleases,
      yield* openSessionFront(session),
    )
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
    const inherited = inheritConstraints(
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
    const asking = yield* withinProfile(inherited)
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
          if (yield* OpeningTv) return yield* nextSessionId(db, attendees)
          const reused = yield* reusableSession({
            owner: (yield* requestOwners(db))[0] ?? null,
            attendees,
            request: asking.request || null,
            rule: asking.rule ?? (asking.by ? 'by' : 'default'),
          })
          found(reused)
          return reused?.id ?? (yield* nextSessionId(db, attendees))
        })

/** The request with the entry shown of each film it names of the Session's (#3377). */
const shownRequest = (
  { shown }: OtherReleases,
  request: RecommendSessionRequest,
): RecommendSessionRequest => {
  const { keep, swap, bringBack, exceptions, nominate } = request
  const ids = (list: ReadonlyArray<string>) => [
    ...new Set(requestIds(list).map(shown)),
  ]
  return {
    ...request,
    ...(keep && { keep: ids(keep) }),
    ...(swap && { swap: ids(swap) }),
    ...(bringBack && { bringBack: ids(bringBack) }),
    ...(exceptions && { exceptions: ids(exceptions) }),
    ...(nominate && {
      nominate: { ...nominate, film: shown(nominate.film) },
    }),
  }
}

/** The request `given` with its Casa (#489), the Casa's Coleção (#656)
 * and the child among the Presentes (#1116), read from `front`, the open
 * Session's, which a redo reads when not given. */
const householdRequest = (
  given: RecommendSessionRequest,
  front?: YamlMapping,
) =>
  Effect.gen(function* () {
    const fromHousehold = yield* withHousehold(
      given.session ? shownRequest(yield* otherReleases, given) : given,
    )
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
  forVoting: VotingRetry | true = true,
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
        forVoting,
      },
      count,
      refillOnly === undefined ? asked : [...asked, ...refillOnly],
      regenerate,
      sessionIdOf(session, asking, (found) => {
        reused = found
      }),
    )
    return {
      ranked,
      reused: reused as ReusedSession | undefined,
      // With the names they learnt from the list: a request that takes this
      // one, prepared, never evaluates its own (#4544).
      kept: keptConstraints(asked),
    }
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
  retry?: VotingRetry,
) =>
  Effect.gen(function* () {
    const { household, request } = yield* openingStage(
      'request',
      householdRequest(given),
    )
    const requested = yield* requestCount(request)
    const { keep, session } = yield* openingStage(
      'request',
      checkSessionRequest(request),
    )
    if (dry && session !== undefined)
      return yield* engineError(
        'invalid_usage',
        'só se prepara a Recomendação de uma Sessão nova',
      )
    const { today } = yield* Run
    const synced =
      session === undefined && !dry
        ? yield* openingStage('trakt', syncedTrakt(request.attendees ?? []))
        : []
    const ask = yield* openingStage(
      'request',
      sessionRequest(request, session, keep, expectedVersion, today),
    )
    const count = ask.asking.count ?? requested
    const ranking = Effect.andThen(
      listCame('computed'),
      openingStage(
        'candidates',
        rankingOf(ask, household?.slug, count, session, retry),
      ),
    )
    // The Session's file is of everyone in it, so it has the default names.
    const made = yield* rankOnce(session, request, ranking, dry).pipe(
      Effect.provideService(NameReader, DEFAULT_TITLE_NAMES),
    )
    return {
      ...ask,
      request,
      household,
      session,
      synced,
      count,
      ...made,
    }
  })

/** Rank against the saved request without writing another billboard version. */
export const retryDeck = Effect.fnUntraced(function* (
  session: string,
  version: number,
  keep: string[],
  retry: VotingRetry,
) {
  const request = yield* sessionRedoRequest(session)
  const { ranked } = yield* rankInSession(
    { ...request, keep },
    version,
    false,
    retry,
  )
  return ranked.votingDeck ?? []
})

/** `ranking` in the one place there is for a preparation (#4542), or refused
 * while another computes: a queue would hold the thread for longer. */
const inPreparingPlace = <A, E, R>(ranking: Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const { preparing } = yield* ResultCache
    const ranked = yield* preparing.withPermitsIfAvailable(1)(ranking)
    return Option.isSome(ranked)
      ? ranked.value
      : yield* engineError(
          'rate_limited',
          'outra Recomendação já está sendo preparada',
        )
  })

/** `ranking`, a preparation when it is `dry` and one somebody waits for when
 * it is not. A new Session shares its read with an identical one in flight; a
 * redo does not. A paired TV's always opens a new file (#1810), so it shares
 * only with another TV's, as the one it prepared (#4869). */
const rankOnce = <A, E, R>(
  session: string | undefined,
  request: RecommendSessionRequest,
  ranking: Effect.Effect<A, E, R>,
  dry: boolean,
) =>
  Effect.gen(function* () {
    const { turns } = yield* ResultCache
    const preparation = dry ? turns.preparation() : undefined
    const inTurn = preparation
      ? inPreparingPlace(preparation.run(ranking))
      : turns.awaited(ranking)
    const onTv = (yield* OpeningTv) !== null
    return session === undefined
      ? yield* openingStage(
          'sharing',
          sharedRead(onTv ? 'openTvSession' : 'openSession', request, inTurn, {
            taken: listCame,
            joined: preparation?.hurry,
          }),
        )
      : yield* inTurn
  })

/** The warnings of reading the Presentes' Trakt, and their other connected
 * services (#4197), before a new Session (#269), signed by the Dono logado. */
const syncedTrakt = (attendees: ReadonlyArray<string>) =>
  Effect.gen(function* () {
    const author = yield* authorFor((yield* Owner) ?? undefined)
    return [
      ...(yield* syncAttendeesTrakt(attendees, author)),
      ...(yield* syncAttendeesServices(attendees, author)),
    ]
  })

// Only the recommendation's own warnings go into the version (#550).
function storedRecommendation(
  recommendation: Omit<SessionRecommendation, 'session'>,
  votingDeck: Recommendation['votingDeck'],
  warnings: Recommendation['warnings'],
) {
  return { ...recommendation, votingDeck, warnings: versionWarnings(warnings) }
}

/** The answer of a Recomendação with its films by the names who asks reads. */
const inHerNames = Effect.fnUntraced(function* (
  given: Omit<SessionRecommendation, 'session'>,
) {
  const { refusedNominations, dropped } = given
  const byId = ({ id }: { readonly id: string }) => id
  return {
    ...given,
    films: isDefaultNames(yield* readerTitleNames)
      ? given.films
      : yield* inReaderNames(given.films, byId),
    ...(refusedNominations && {
      refusedNominations: yield* inReaderNames(refusedNominations, byId),
    }),
    ...(dropped && { dropped: yield* inReaderNames(dropped, byId) }),
  }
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
      regenerate,
      warnings,
      nominations,
      count,
      ranked: rankedWithRelaxed,
      reused,
      kept,
    } = yield* rankInSession(given, expectedVersion, false)
    const { relaxed, votingDeck, ...ranked } = rankedWithRelaxed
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
      kept,
      asking.kind,
      recommendation.panel,
      recommendation.settings,
    )
    const stored = storedRecommendation(
      recommendation,
      votingDeck,
      ranked.warnings,
    )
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
    return {
      ...(yield* inHerNames(recommendation)),
      session: ref,
      ...(reused && { reused: true }),
    }
  })

export const recommendSession = (request: RecommendSessionRequest) => {
  const recommended = Effect.andThen(
    seeAttendeeOptions,
    recommendInSession(request),
  )
  return request.session ? recommended : timedOpening('open', recommended)
}

/** The Recomendação `recommendSession` would open for `request`, computed
 * now and written nowhere (#1583): no Session file, no Convite, no Trakt
 * read. The open that follows with the same request on the same data takes
 * this list (or waits for it, if it is still being computed) instead of
 * computing another. Only a new Session is prepared, and only one is
 * computed at a time: another is `rate_limited` (#4542). One that joins an
 * equal request, or finds its list kept, computes nothing and passes. */
export const prepareSession = (request: RecommendSessionRequest) =>
  timedOpening(
    'prepare',
    Effect.andThen(
      seeAttendeeOptions,
      Effect.map(rankInSession(request, undefined, true), ({ ranked }) => ({
        films: ranked.films.length,
      })),
    ),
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

// Sessions gone quiet: the ones whose last activity was some days before today. The Lembrete (#580) asks for those
// of one to three days ago. (The home's "Como foi?" card, #546, reads its own in `stale.ts`.)

const DAY_MS = 86_400_000

/** Days from `from` to `to`, both `YYYY-MM-DD`. */
const daysBetween = (from: string, to: string): number =>
  Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS)

const dateOf = (value: YamlValue | undefined): string | null =>
  value !== undefined && pyTruthy(value) ? pyStrValue(value) : null

/** The day of the Session's last activity: its current version (`date`,
 * or `redone_on` after a redo), the confirmation of tonight's film, or its
 * Feedback (recorded or corrected). */
export const lastActivity = (front: YamlMapping): string => {
  const tonight = front.get('tonight')
  const feedback = front.get('feedback')
  const dates = [
    dateOf(front.get('date')),
    dateOf(front.get('redone_on')),
    isMapping(tonight) ? dateOf(tonight.get('date')) : null,
    ...(isMapping(feedback)
      ? [
          dateOf(feedback.get('recorded_on')),
          dateOf(feedback.get('corrected_on')),
        ]
      : []),
  ].filter((date): date is string => date !== null)
  return dates.sort().at(-1) ?? ''
}

export interface QuietSession {
  readonly id: string
  readonly frontmatter: YamlMapping
  /** Days since its last activity. */
  readonly days: number
}

/** The Sessions not deleted whose last activity was `from` to `to` days
 * before `today`, both inclusive, in id order. */
export const quietSessions = (today: string, from: number, to: number) =>
  Effect.gen(function* () {
    const quiet: QuietSession[] = []
    for (const id of yield* sessionIds) {
      const { frontmatter } = yield* readSessionFile(id)
      if (isDeleted(frontmatter)) continue
      const days = daysBetween(lastActivity(frontmatter), today)
      if (days >= from && days <= to) quiet.push({ id, frontmatter, days })
    }
    return quiet
  })

/** Refazer on Início (#2944): a new Session with the group and the request
 * of Session `id`, which stays as it is, from the same Casa while the
 * request's Dono is still in it. */
export const repeatSession = (id: string) =>
  Effect.gen(function* () {
    const { frontmatter } = yield* readSession(id)
    const { household } = householdOf(frontmatter)
    const casa =
      household &&
      (yield* requestedHousehold(household).pipe(
        Effect.map((h) => h.slug),
        Effect.catchIf(
          (error) => error.code === 'unknown_household',
          () => Effect.undefined,
        ),
      ))
    return yield* recommendSession({
      ...versionRequest(currentVersion(frontmatter)),
      ...(casa && { household: casa, householdFilled: true }),
    })
  })
