import { homeProgress, watchPage, type ToWatchRequest } from './to-watch.ts'
import { animeOf, animeSql } from '../catalog/title-kind.ts'
import { timedPart } from '../runtime/timing.ts'
import { storedExtras } from '../catalog/film-details.ts'
import { cachedArt } from '../catalog/same-work.ts'
import {
  episodeAirDates,
  keptStill,
  labelOfEpisode,
  seasonWithNames,
} from '../catalog/episode-names.ts'
import { filmTileMeta } from '../catalog/film-page.ts'
import { numOrNull, text } from '../sqlite/row.ts'
import {
  progressNow,
  followsEpisode,
  episodeVisibility,
  orderedEpisodes,
  isShown,
  markedCatalog,
  showEpisodes,
  type EpisodeJson,
  type EpisodeViewer,
} from '../episodes/actions.ts'
import { isShortEpisode } from '../episodes/duration.ts'
import { sendEpisodesToTrakt } from '../episodes/trakt.ts'
import { currentEpisodes } from '../episodes/move.ts'
import { mergeImportedEpisodes } from '../episodes/facts.ts'
import { endShowStates, readShowStates } from '../episodes/show-states.ts'
import * as crypto from 'node:crypto'
import { Clock, Effect, Result } from 'effect'
import {
  AGE_RATING_SQL,
  CLASSIND_PROPERTIES,
  ratingAge,
} from '../catalog/credits.ts'
import { rankedTitles } from '../catalog/search.ts'
import {
  accountByPerson,
  readAccounts,
  writeAccounts,
  DataStore,
  ENGINE_AUTHOR,
} from '../data/DataStore.ts'
import { savePersonAndSync } from '../people/actions.ts'
import { profileApproval } from '../people/profile-approval.ts'
import { DEFAULT_AUDIO_PROFILE } from '../people/audio-profile.ts'
import { personColors } from '../people/colors.ts'
import { targetLabel } from '../people/facts.ts'
import {
  finderSource as source,
  onlineRating,
  restoreProgress,
  addItem,
  items,
  replaceItem,
  type EpisodePlace,
  type Person,
} from '../people/Person.ts'
import { readPeople, resolvePerson, savePerson } from '../people/people.ts'
import { pyRound, pyIsoDate } from '../compat/text.ts'
import { warmTaste } from '../recommendation/similarity.ts'
import { groupSatisfaction } from '../recommendation/header.ts'
import type { RecommendedFilm } from '../recommendation/ranking.ts'
import { openingShows, releases } from '../catalog/availability.ts'
import { Tmdb } from '../sources/Tmdb.ts'
import type { EpisodeDetails } from '../sources/tmdb-season.ts'
import {
  dayThere,
  type EngineError,
  engineError,
  Environment,
} from '../runtime/EngineError.ts'
import {
  AccountAccess,
  ownSignIn,
  Owner,
  requestToday,
  ResultCache,
  Run,
  sharedRead,
} from '../runtime/Run.ts'
import {
  attendedSessions,
  listSessions,
  OpeningTv,
  type RecommendSessionRequest,
  type SessionSummary,
} from '../sessions/directory.ts'
import { readOpenSession, sessionAttendees } from '../sessions/file.ts'
import {
  recordedFeedback,
  type ToldReaction,
} from '../sessions/participation.ts'
import { prepareSession, recommendSession } from '../sessions/redo.ts'
import { cardBadges } from './card-badges.ts'
import {
  digestWithoutPlayback,
  homeBehind,
  homeTitles,
  makeHome,
  notMade,
  readBy,
} from './home-titles.ts'
import { newEpisodes } from './new-episodes.ts'
import { delayToHour, sleepWithoutHolding } from '../data/transfer.ts'
import {
  derive,
  digest,
  identifierHash,
  keepAccess,
  login,
  loginDenied,
  newSalt,
} from './access.ts'
import { confirmOpenTonight } from '../sessions/votes.ts'
import {
  otherReleases,
  Sqlite,
  type Connection,
  type Row,
} from '../sqlite/Sqlite.ts'
import type { OtherReleases } from '../catalog/shown-entry.ts'
import { offered } from '../stats/reports.ts'
import {
  type Household,
  isBrowserRemote,
  isWebTv,
  membershipOf,
  type RemoteGrant,
  type TvGrant,
  readHouseholds,
  readHouseholdFile,
  tvGrants,
  webTvId,
  withTvGrants,
  writeHousehold,
} from './Household.ts'
import { linked } from './household-link.ts'
import { checkPin, invalidPin } from './pin-limit.ts'
import { PIN_PROOF_MS, pinSalt } from './pin-salt.ts'
import {
  change,
  changeSettings,
  reader,
  readHousehold,
  requester,
  visible,
  visibleSettings,
} from './households.ts'
import { playingCredentialOf } from './platform-keys.ts'
import {
  playbackTermsOf,
  recordPlaybackTerms,
  requirePlayback,
} from './playback-gate.ts'
import {
  misnamedByLogo,
  type Named,
  namesOf,
  secondOf,
  shownNames,
  titlesSql,
} from '../catalog/title.ts'
import type { ClassIndRating } from '../catalog/credits.ts'
import {
  allowedTitles,
  forChildren,
  groupLimit,
  profileLimit,
  stricterRating,
} from './child-limit.ts'

export interface HouseholdSession extends Pick<
  SessionSummary,
  'id' | 'date' | 'open' | 'chosen' | 'chosenTitle' | 'chosenSecondTitle'
> {
  readonly attendees: ReadonlyArray<string>
  readonly reactions: ReadonlyArray<ToldReaction>
}

export interface MemberSatisfaction {
  readonly person: string
  /** Rounded to 4 places; null with no reaction in the Casa's window. */
  readonly satisfaction: number | null
  /** The Casa's Sessions of her window she reacted in. */
  readonly sessions: number
}

export interface HouseholdHistory {
  readonly household: string
  readonly sessions: ReadonlyArray<HouseholdSession>
  readonly satisfaction: ReadonlyArray<MemberSatisfaction>
  /** The years of its Retrospectivas on offer (#625), the latest first. */
  readonly reviewYears: ReadonlyArray<number>
}

/** The history of Casa `household`, to a Dono member. */
export const householdHistory = Effect.fnUntraced(function* (input: {
  readonly household: string
}) {
  const household = yield* readHousehold(input)
  const { weights } = yield* Environment
  const { today } = yield* Run
  const { sessions } = yield* listSessions
  const own = sessions.filter(
    (s) => s.household?.household === household.household,
  )
  const told = yield* Effect.forEach(own, (s) =>
    s.open ? Effect.succeed(null) : recordedFeedback(s.id),
  )
  const group = yield* (yield* Sqlite).read((db) =>
    groupSatisfaction(db, household.members, weights.satisfaction.window, {
      household: household.household,
      strict: true,
    }),
  )
  return {
    household: household.household,
    sessions: own.map((s, i) => ({
      id: s.id,
      date: s.date,
      open: s.open,
      attendees: s.attendees as string[],
      chosen: s.chosen,
      chosenTitle: s.chosenTitle,
      ...(s.chosenSecondTitle && { chosenSecondTitle: s.chosenSecondTitle }),
      reactions: told[i]?.reactions ?? [],
    })),
    satisfaction: household.members.map((person) => {
      const mine = group.people.get(person)
      return {
        person,
        satisfaction: mine === undefined ? null : pyRound(mine.satisfaction, 4),
        sessions: mine?.sessions ?? 0,
      }
    }),
    reviewYears: [...new Set(own.map((s) => Number(s.date.slice(0, 4))))]
      .filter((year) => offered(year, today))
      .toSorted((a, b) => b - a),
  } satisfies HouseholdHistory
})

// Device grants and playback contracts are documented in ADR 0014.

export interface TvDevice {
  readonly name?: string
  readonly target?: boolean
  readonly id: string
  readonly pairedOn: string
  /** The last day it opened (#3204); absent when none was recorded. */
  readonly usedOn?: string
  /** Not used for `UNUSED_DAYS`: the ones Limpar offers to disconnect. */
  readonly unused?: true
}

const signedIn = Effect.gen(function* () {
  if ((yield* Owner) === null)
    return yield* engineError('invalid_usage', 'Entre para cuidar da TV.')
})

const UNUSED_DAYS = 30
/** The day the last use began to be recorded (#3204). A device with none
 * counts from here, so one in use is not called unused for its old pairing. */
const USE_RECORDED_SINCE = '2026-12-23'

function isUnused({ pairedOn, usedOn }: TvGrant, today: string) {
  const since =
    usedOn ?? (pairedOn > USE_RECORDED_SINCE ? pairedOn : USE_RECORDED_SINCE)
  return (Date.parse(today) - Date.parse(since)) / 86400000 >= UNUSED_DAYS
}

/** `today` for what is unused by then; without it, nothing is said of it. */
export function pairedDevices(h: Household, today?: string) {
  return [...tvGrants(h)].map(([id, grant]): TvDevice => {
    const { pairedOn, usedOn, target, name } = grant
    return {
      ...(name && { name }),
      ...(target ? { target } : {}),
      id,
      pairedOn,
      ...(usedOn && { usedOn }),
      ...(today && isUnused(grant, today) && { unused: true }),
    }
  })
}

export const householdTvs = Effect.fnUntraced(function* (household: string) {
  yield* signedIn
  const h = yield* visibleSettings(household, yield* requester)
  return pairedDevices(h, yield* requestToday)
})

/** What a phone says it is, or `kept`: the SHA-256 in hex of that, from a
 * server that holds it only that way while a code waits (#4633). */
export type PhoneInstallation = string | { readonly kept: string }

/** The hash kept of what a phone says it is: a SHA-256 in hex, never kept as
 * it came. */
const installationHash = (value: PhoneInstallation) => {
  const hashed = typeof value === 'string' ? value : value.kept
  return /^[a-f0-9]{64}$/.test(hashed)
    ? Effect.succeed(typeof value === 'string' ? digest(value) : value.kept)
    : engineError('invalid_usage', 'Confira o aparelho.')
}

type Entering = {
  readonly target: boolean
  /** `isWebTv`. */
  readonly web?: boolean
  readonly shared: boolean
  readonly installation?: PhoneInstallation
}

/** How many devices may be in a Casa by its password or its link, as many as
 * the browsers. */
const SHARED_DEVICES = 128

/** Lets one more of those in: past the limit, the one unused for longest
 * leaves. One a Conta or a Dono connected never does. */
function makeRoom(grants: Map<string, TvGrant>) {
  const byUse = [...grants]
    .filter(([, { shared }]) => shared)
    .map(([id, { usedOn, pairedOn }]) => ({ id, since: usedOn ?? pairedOn }))
    .toSorted((a, b) => a.since.localeCompare(b.since))
  for (const { id } of byUse.slice(0, -(SHARED_DEVICES - 1))) grants.delete(id)
}

/** Takes the entries of the phone that enters again out, and gives the name it
 * had: it stays. */
function takeOlder(grants: Map<string, TvGrant>, phone: string) {
  let name: string | undefined
  for (const [device, grant] of grants) {
    if (grant.installation !== phone) continue
    name = grant.name ?? name
    grants.delete(device)
  }
  return name
}

const issueDevice = Effect.fnUntraced(function* (
  h: Household,
  today: string,
  { target, web, shared, installation }: Entering,
) {
  const deviceToken =
    h.slug + '.' + crypto.randomBytes(32).toString('base64url')
  const random = crypto.randomBytes(8).toString('hex')
  const id = web ? webTvId(random) : random
  const grants = tvGrants(h)
  const phone = installation && (yield* installationHash(installation))
  const name = phone ? takeOlder(grants, phone) : undefined
  if (shared) makeRoom(grants)
  grants.set(id, {
    hash: digest(deviceToken),
    pairedOn: today,
    target,
    shared,
    ...(name && { name }),
    ...(phone && { installation: phone }),
    // Each remote is brought again (#3035), to the TV and by the phone alike.
    remotes: new Map(),
  })
  yield* writeHousehold(withTvGrants(h, grants))
  return { deviceToken, id }
})

export const pairTv = Effect.fnUntraced(function* (
  household: string,
  target = false,
  installation?: PhoneInstallation,
  web = false,
) {
  yield* ownSignIn
  yield* signedIn
  const today = yield* requestToday
  return yield* change(household, 'pair TV', (h) =>
    issueDevice(h, today, { target, web, shared: false, installation }),
  )
})

export const revokeTv = Effect.fnUntraced(function* (
  household: string,
  id: string,
) {
  yield* signedIn
  yield* changeSettings(household, 'revoke TV', (h) => removeGrant(h, id))
})

/** Limpar (#3204): disconnects the devices she was shown, but for one used
 * since then. */
export const disconnectUnused = Effect.fnUntraced(function* (
  household: string,
  ids: readonly string[],
) {
  yield* signedIn
  const today = yield* requestToday
  return yield* changeSettings(household, 'disconnect unused devices', (h) =>
    Effect.gen(function* () {
      const grants = tvGrants(h)
      const before = grants.size
      for (const id of ids) {
        const grant = grants.get(id)
        if (grant && isUnused(grant, today)) grants.delete(id)
      }
      yield* writeHousehold(withTvGrants(h, grants))
      return { disconnected: before - grants.size }
    }),
  )
})

function removeGrant(h: Household, id: string) {
  const grants = tvGrants(h)
  grants.delete(id)
  return writeHousehold(withTvGrants(h, grants))
}

const denied = () => engineError('not_found', 'TV desconectada.')
const invalid = () =>
  engineError('invalid_usage', 'Confira os perfis e o filme na TV.')

const paired = Effect.fnUntraced(function* (token: string) {
  const [slug, secret, ...proofs] = token.split('.')
  const h = slug && (yield* readHouseholdFile(slug))
  if (!h) return yield* denied()
  const binding = slug + '.' + secret
  const hash = digest(binding)
  const grant = [...tvGrants(h)].find(([, g]) => g.hash === hash)
  if (!grant) return yield* denied()
  return {
    ...(yield* roster(h, binding, proofs)),
    id: grant[0],
    deviceName: grant[1].name,
    target: grant[1].target,
    web: isWebTv(grant[0]),
  }
})

/** Whether the grant is of the page of a TV's browser (#4026), which may ask
 * what no app may. It is as the pairing recorded it, whatever asks now. */
export const isTvPage = Effect.fnUntraced(function* (token: string) {
  const { web } = yield* paired(token)
  return { web }
})

export const currentMembers = Effect.fnUntraced(function* (h: Household) {
  const people = new Map((yield* readPeople).map((p) => [p.slug, p]))
  return h.members.flatMap((slug) => people.get(slug) ?? [])
})

const includesAll = (members: readonly Person[], people: readonly string[]) =>
  people.length > 0 &&
  new Set(people).size === people.length &&
  people.every((slug) => members.some((p) => p.slug === slug))

export const signOutDevice = Effect.fnUntraced(function* (token: string) {
  return yield* (yield* DataStore).transactionFiles(
    { author: ENGINE_AUTHOR, message: 'sign out Casa device' },
    Effect.fnUntraced(function* () {
      const { h, id } = yield* paired(token)
      yield* removeGrant(h, id)
      return { signedOut: true }
    }),
  )
})

/** Takes out a device whose grant nobody collected (#4636). The server asks,
 * with no Dono: whoever confirmed it may have left the Casa since. One already
 * gone, or a Casa that is, is done. */
export const removeUncollectedDevice = Effect.fnUntraced(function* (
  household: string,
  id: string,
) {
  yield* (yield* DataStore).transactionFiles(
    { author: ENGINE_AUTHOR, message: 'remove uncollected Casa device' },
    Effect.fnUntraced(function* () {
      const h = yield* readHouseholdFile(household)
      if (h && tvGrants(h).has(id)) yield* removeGrant(h, id)
    }),
  )
})

/** The device opened the app (#3204): the day, once a day, and which phone it
 * is, for one connected before it said so. */
export const openDevice = Effect.fnUntraced(function* (
  token: string,
  installation?: string,
) {
  const today = yield* requestToday
  const phone = installation && (yield* installationHash(installation))
  const known = (grant: TvGrant | undefined) =>
    grant?.usedOn === today && (!phone || grant.installation === phone)
  const { h: seen, id: device } = yield* paired(token)
  if (known(tvGrants(seen).get(device))) return
  yield* (yield* DataStore).transactionFiles(
    { author: ENGINE_AUTHOR, message: 'open Casa device' },
    Effect.fnUntraced(function* () {
      const { h, id } = yield* paired(token)
      const grants = tvGrants(h)
      const grant = grants.get(id)
      if (!grant || known(grant)) return
      grants.set(id, {
        ...grant,
        usedOn: today,
        ...(phone && { installation: phone }),
      })
      yield* writeHousehold(withTvGrants(h, grants))
    }),
  )
})

export const nameDevice = Effect.fnUntraced(function* (
  token: string,
  value: string,
  initial = false,
) {
  const name = value.trim()
  if (!name || name.length > 48 || /[\p{Cc}\p{Cf}]/u.test(name))
    return yield* invalid()
  return yield* (yield* DataStore).transactionFiles(
    { author: ENGINE_AUTHOR, message: 'name paired device' },
    Effect.fnUntraced(function* () {
      const { h, id } = yield* paired(token)
      const grants = tvGrants(h)
      const grant = grants.get(id)
      if (!grant) return yield* denied()
      if (initial && grant.name) return { deviceName: grant.name }
      grants.set(id, { ...grant, name })
      yield* writeHousehold(withTvGrants(h, grants))
      return { deviceName: name }
    }),
  )
})

/** What the remotes call a TV: with the end of its id when another of the Casa
 * has its name, as Aparelhos and the TV's own page show it. */
function tvName(
  grants: ReadonlyMap<string, TvGrant>,
  id: string,
  name: string,
) {
  const twin = [...grants].some(
    ([other, grant]) => other !== id && grant.target && grant.name === name,
  )
  return twin ? name + ' · ' + id.slice(-4).toUpperCase() : name
}

/** The phones and browsers this TV remembers (#3035), each by its name now, and who
 * is in the Casa, for the checks of its live connection. */
export const tvRemotes = Effect.fnUntraced(function* (token: string) {
  const { h, id, all, deviceName } = yield* paired(token)
  const grants = tvGrants(h)
  const names = new Map(all.map((p) => [p.slug, p.name]))
  return {
    id,
    household: h.slug,
    ...(deviceName && { deviceName: tvName(grants, id, deviceName) }),
    members: all.map((p) => p.slug),
    remotes: [...(grants.get(id)?.remotes ?? [])].flatMap(
      ([remote, { person }]) => {
        const owner = names.get(person)
        const phone = grants.get(remote)
        if (owner === undefined || !(phone || isBrowserRemote(remote)))
          return []
        const name = phone
          ? (phone.name ?? 'Celular de ' + owner)
          : 'Navegador de ' + owner
        return [{ id: remote, name, person }]
      },
    ),
  }
})

const changeRemotes = Effect.fnUntraced(function* (
  token: string,
  message: string,
  edit: (
    remotes: Map<string, RemoteGrant>,
    casa: { h: Household; grants: ReadonlyMap<string, TvGrant>; id: string },
  ) => boolean,
) {
  yield* (yield* DataStore).transactionFiles(
    { author: ENGINE_AUTHOR, message },
    Effect.fnUntraced(function* () {
      const { h, id } = yield* paired(token)
      const grants = tvGrants(h)
      const grant = grants.get(id)
      if (!grant) return yield* denied()
      const remotes = new Map(grant.remotes)
      if (!edit(remotes, { h, grants, id })) return yield* invalid()
      grants.set(id, { ...grant, remotes })
      yield* writeHousehold(withTvGrants(h, grants))
    }),
  )
  return yield* tvRemotes(token)
})

/** The TV of `token` accepts the phone or the browser from now on, brought by
 * `person`. */
export const rememberRemote = Effect.fnUntraced(function* (
  token: string,
  remote: string,
  person: string,
) {
  const addedOn = yield* requestToday
  return yield* changeRemotes(
    token,
    'remember remote',
    (remotes, { h, grants, id }) => {
      const grant = grants.get(remote)
      const phone = remote !== id && grant?.target === false
      if (!(phone || isBrowserRemote(remote)) || !h.members.includes(person))
        return false
      remotes.set(remote, { person, addedOn })
      return true
    },
  )
})

export const forgetRemote = (token: string, remote: string) =>
  changeRemotes(token, 'forget remote', (remotes) => {
    remotes.delete(remote)
    return true
  })

export const tvProfiles = Effect.fnUntraced(function* (token: string) {
  const known = yield* paired(token)
  const { h, all, id, target, deviceName } = known
  // The Termos de reprodução (#2611): the device asks a profile in `pending` before its first play.
  const terms = yield* playbackTermsOf(
    h.slug,
    all.map((p) => p.slug),
  )
  return {
    id,
    target,
    ...(deviceName && { deviceName }),
    ...profileList(known, yield* requestToday, id),
    playback: terms !== null,
    ...(terms?.pending.length && { playbackTerms: terms }),
  }
})

/** The Casa as a Chromecast needs it (#4029): what `tvProfiles` tells a
 * paired TV, of the signed-in profile alone. */
export const castProfile = Effect.fnUntraced(function* (household: string) {
  const person = yield* reader
  const h = yield* visible(household, person)
  const terms = yield* playbackTermsOf(h.slug, [person.slug])
  return {
    /** Another once she left the Casa, also if she came back. */
    membership: membershipOf(h, person.slug),
    casa: {
      household: h.slug,
      name: h.name,
      profiles: [
        {
          person: person.slug,
          name: person.name,
          playbackProfile: person.audioProfile ?? DEFAULT_AUDIO_PROFILE,
        },
      ],
      playback: terms !== null,
      ...(terms?.pending.length && { playbackTerms: terms }),
    },
  }
})

export const setHouseholdLogin = Effect.fnUntraced(function* (
  household: string,
  identifier: string,
  password: string,
) {
  if (
    !(yield* Owner) ||
    !/^[a-z0-9-]{4,48}$/i.test(identifier.trim()) ||
    password.trim().length < 4 ||
    password.length > 128
  )
    return yield* loginDenied()
  yield* ownSignIn
  yield* visible(household, yield* requester)
  const id = identifierHash(identifier)
  const salt = newSalt()
  const hash = yield* derive(password, salt)
  yield* change(household, 'set login', (h) =>
    Effect.gen(function* () {
      if (
        (yield* readHouseholds).some(
          (other) => other.slug !== h.slug && login(other)?.identifier === id,
        )
      )
        return yield* loginDenied()
      const rest = new Map(h.rest)
      rest.set('household_login', [id, salt, hash.toString('hex')].join('.'))
      const grants = tvGrants(h)
      for (const [device, grant] of grants)
        if (grant.shared) grants.delete(device)
      yield* writeHousehold(withTvGrants({ ...h, rest }, grants))
    }),
  )
  yield* keepAccess(household, { identifier, password, revision: salt })
})

// Only the server keeps this reference. A reset or a recreated Casa gets a fresh salt.
export interface HouseholdAccess {
  readonly household: string
  readonly session: string
  readonly revision: string
}

export const signInHousehold = Effect.fnUntraced(function* (
  identifier: string,
  password: string,
) {
  if (identifier.length > 64 || password.length > 128)
    return yield* loginDenied()
  const id = identifierHash(identifier)
  const h = (yield* readHouseholds).find(
    (candidate) => login(candidate)?.identifier === id,
  )
  const saved = h && login(h)
  const actual = yield* derive(password, saved?.salt ?? newSalt())
  const expected = Buffer.from(saved?.hash ?? '', 'hex')
  if (!h || !saved || !crypto.timingSafeEqual(actual, expected))
    return yield* loginDenied()
  return {
    household: h.slug,
    revision: saved.salt,
    session: crypto.randomBytes(32).toString('hex'),
  }
})

/** The Casa a browser or device entered by its password or link, while that
 * password is still the one; it fails with `household_access_ended`. */
export const sharedHousehold = Effect.fnUntraced(function* (
  access: HouseholdAccess,
) {
  const h = yield* readHouseholdFile(access.household)
  if (!h || !access.revision || login(h)?.salt !== access.revision)
    return yield* engineError(
      'invalid_usage',
      'Confira o identificador e a senha da Casa.',
      'household_access_ended',
    )
  return h
})

/** Pairs the device of who proved the identifier and the password, or opened
 * `link`, the token of the Link da Casa, which must still work now; or a TV
 * that a browser of the Casa confirms (#4068). It leaves with that password. */
export const pairSignedIn = Effect.fnUntraced(function* (
  access: HouseholdAccess,
  target = false,
  installation?: PhoneInstallation,
  link?: string,
  web = false,
) {
  const today = yield* requestToday
  return yield* (yield* DataStore).transactionFiles(
    { author: ENGINE_AUTHOR, message: 'sign in Casa device' },
    Effect.fnUntraced(function* () {
      const h = yield* sharedHousehold(access)
      if (link !== undefined && (yield* linked(link))?.slug !== h.slug)
        return yield* loginDenied()
      return yield* issueDevice(h, today, {
        target,
        web,
        shared: true,
        installation,
      })
    }),
  )
})

export const signInDevice = (
  identifier: string,
  password: string,
  target = false,
  installation?: string,
) =>
  Effect.flatMap(signInHousehold(identifier, password), (access) =>
    pairSignedIn(access, target, installation),
  )

export const sharedProfiles = Effect.fnUntraced(function* (
  access: HouseholdAccess,
  proofs: string[] = [],
) {
  const h = yield* sharedHousehold(access)
  const known = yield* roster(h, access.session, proofs)
  return profileList(known, yield* requestToday)
})

type Roster = Effect.Success<ReturnType<typeof roster>>

/** A profile as every picker and menu draws it. */
export const faceOf = (member: Person, today: string) => ({
  person: member.slug,
  name: member.name,
  avatar: {
    initial: member.name.slice(0, 1).toUpperCase(),
    color: personColors([member.slug]).get(member.slug),
    // Her Avatar from the gallery (#1951); without it, the initial.
    ...(member.avatar !== undefined && { id: member.avatar }),
  },
  // "Infantil" on the picker, and what the Finder shows her (#1957).
  ...childOf(member, today),
})

function profileList(
  { h, all, locked, pins }: Pick<Roster, 'h' | 'all' | 'locked' | 'pins'>,
  today: string,
  device?: string,
) {
  return {
    household: h.slug,
    name: h.name,
    profiles: all.map((member) => ({
      // Asked again at each change to her, also while she is unlocked in a
      // group (#3674).
      ...(pins.has(member.slug) && { pin: true }),
      ...(locked.has(member.slug) && {
        locked: true,
        ...(device && { recovery: localKey(device, locked.get(member.slug)!) }),
      }),
      membership: membershipOf(h, member.slug),
      ...faceOf(member, today),
      // Her audio and subtitle choices (#1811); the TV picks the tracks.
      playbackProfile:
        locked.has(member.slug) && member.audioProfile
          ? {
              ...member.audioProfile,
              animeVoices: undefined,
              skipFiller: undefined,
            }
          : (member.audioProfile ?? DEFAULT_AUDIO_PROFILE),
    })),
  }
}

/** A row of the home its read failed for: empty, with the error's code in the
 * log. */
const noRow =
  <A = never>(row: string) =>
  ({ code }: EngineError) =>
    Effect.as(
      Effect.logWarning(`Início: the row ${row} is empty (${code})`),
      [] as A[],
    )

/** The home's Lançamentos (#1953): the films, the ones the Catálogo has, so each
 * opens and plays like any other card. A source that fails leaves the row
 * empty, never the home. */
const homeReleases = releases({ kinds: { include: ['film'] } }).pipe(
  Effect.map(({ items }) =>
    items.flatMap<ReturnType<typeof card>>((item) =>
      item.filmId === null
        ? []
        : [
            {
              id: item.filmId,
              ...shownNames(item),
              originalTitle: item.originalTitle,
              year: Number(item.date.slice(0, 4)),
              poster: item.poster,
              synopsis: null,
              runtimeMinutes: null,
              genres: item.genres,
              imdbRating: null,
            },
          ],
    ),
  ),
  // A broken database is not a failing source: it still fails the home.
  Effect.catchTag('EngineError', noRow<ReturnType<typeof card>>('lancamentos')),
)

/** How many the home's row of shows has. */
const HOME_OPENINGS = 24

/** The home's Estreias de séries (#4087): the shows and the new seasons that
 * open now or soon, `person`'s own among them. Like the Lançamentos, a source
 * that fails leaves the row empty. */
const homeOpenings = (person: string) =>
  openingShows(person).pipe(
    Effect.map((shows) =>
      shows.map((show) => ({
        id: show.filmId,
        title: show.title,
        originalTitle: show.originalTitle,
        // A season's date is not the show's.
        year: show.season === undefined ? Number(show.date.slice(0, 4)) : null,
        poster: show.poster,
        synopsis: null,
        runtimeMinutes: null,
        genres: show.genres,
        imdbRating: null,
        ...animeOf(show),
        kind: 'show' as const,
        ...(show.season !== undefined && { newSeason: show.season }),
      })),
    ),
    Effect.catchTag('EngineError', noRow('estreias')),
  )

/** Each card with the TMDB still and the logo (#3959) the Catálogo keeps, or
 * the ones a series' page brought (#3178). */
const artwork = Effect.fnUntraced(function* (ids: readonly string[]) {
  const [images, misnamed] = yield* (yield* Sqlite).read((db) =>
    Effect.all([storedExtras(db, ids), misnamedByLogo(db, ids)]),
  )
  const shows = yield* cachedArt(ids.filter((id) => !images.has(id)))
  return <T extends { id: string }>(item: T) => {
    const { backdrop, logo } = images.get(item.id) ?? shows.get(item.id) ?? {}
    return {
      ...item,
      ...(backdrop && { backdrop }),
      ...(logo && !misnamed.has(item.id) && { logo }),
    }
  }
})

/** The hero's trailer (#1953): the first film of a row carries its
 * official YouTube trailer, when TMDB has one. */
const withTrailer = Effect.fnUntraced(function* <T extends { id: string }>(
  films: readonly T[],
) {
  const [first, ...rest] = films
  if (!first) return films
  const trailer = yield* (yield* Tmdb)
    .trailer(first.id)
    .pipe(Effect.orElseSucceed(() => null))
  return trailer ? [{ ...first, trailer }, ...rest] : films
})

function childOf(member: Person, today: string) {
  const child = profileLimit(member, today)
  return child ? { child } : {}
}

// Send film metadata only: Evidence and file names never reach the
// living-room screen. Her Nota prevista goes on the title card
// (`predictionOf`, #2151), as the web's shows it.
const card = (film: RecommendedFilm) => ({
  id: film.id,
  ...shownNames(film),
  originalTitle: film.originalTitle,
  year: film.year,
  poster: film.poster,
  synopsis: film.synopsis,
  runtimeMinutes: film.runtimeMinutes,
  genres: film.genres,
  imdbRating: film.imdbRating,
  ...animeOf(film),
})

/** Her Nota prevista on a card (#2151): the value and how sure it is,
 * the title card's view model's `predicted`. */
const predictionOf = (film: RecommendedFilm, person: string) => {
  const rating = film.predictedRating?.[person]
  return rating
    ? { predicted: { value: rating.value, confidence: rating.confidence } }
    : {}
}

/** The credential of a play the access may make, once the gate is open for `players` (none: the Casa alone). */
const playbackGrant = Effect.fnUntraced(function* (
  household: string,
  attendees: readonly string[],
  token: GroupAccess | null,
  session: string | undefined,
  players: readonly string[],
) {
  const access = token ?? { household }
  // A stale selection must not revoke a paired device or cancel other downloads.
  const mismatch = typeof token === 'string' ? invalid : denied
  const { h } = yield* playbackGroup(access, attendees, session, mismatch)
  if (h.slug !== household) return yield* denied()
  yield* requirePlayback(h.slug, players)
  return yield* playingCredentialOf(h.slug)
})

/** Server only. Never serialize this result into the playback response. */
export const playbackCredential = (
  household: string,
  attendees: readonly string[],
  token: GroupAccess | null,
  session?: string,
) => playbackGrant(household, attendees, token, session, [])

/** Server only. The credential to resolve sources now: `playbackCredential`, and the Termos de reprodução (#2611)
 * accepted by every attendee, each on a Conta that answers for her. Signed in, the only attendee is the Conta's own
 * Pessoa; on a paired device or a Casa browser, a profile the device picks is no Conta's word for the others, so
 * no attendee plays on another's acceptance. Listing what plays asks `playbackCredential` alone, so the play
 * action shows and its first tap asks for the terms. */
export const playCredential = (
  household: string,
  attendees: readonly string[],
  token: GroupAccess | null,
  session?: string,
) => playbackGrant(household, attendees, token, session, attendees)

/** `person` accepts the Termos de reprodução of `version` (#2611), where the access lets her play in the Casa: a
 * paired device's or a shared browser's profile, or the logged-in Dono herself. */
export const acceptPlaybackTerms = Effect.fnUntraced(function* (input: {
  readonly household: string
  readonly person: string
  readonly version: number
  readonly token: GroupAccess | null
}) {
  const { household, person, token } = input
  const { h } = yield* playbackGroup(
    token ?? { household },
    [person],
    token === null ? undefined : '',
  )
  if (h.slug !== household) return yield* denied()
  return yield* recordPlaybackTerms({ person, version: input.version })
})

export const titleSuggestions = Effect.fnUntraced(function* (
  people: readonly string[],
  query: string,
) {
  const limit = yield* groupLimit(people)
  return yield* rankedTitles(
    query,
    limit
      ? {
          sql: AGE_RATING_SQL,
          params: [...CLASSIND_PROPERTIES, ratingAge(limit.maxRating)],
        }
      : undefined,
  )
})

export const tvSearch = Effect.fnUntraced(function* (
  token: string,
  person: string,
  query: string,
  attendees: readonly string[] = [person],
) {
  const { members } = yield* paired(token)
  if (!attendees.includes(person) || !includesAll(members, attendees))
    return yield* invalid()
  const found = yield* titleSuggestions(attendees, query)
  const posters = yield* filmTileMeta(found.map((f) => f.id))
  return {
    films: found.map((item) => ({
      ...item,
      poster: posters.find((p) => p.id === item.id)?.poster,
    })),
  }
})

type EpisodeTarget = { episode: string; season: number; number: number }
type Credential = Effect.Success<ReturnType<typeof playbackCredential>>
type Availability = (
  household: string,
  film: string,
  season: number,
  episode: number,
  credential: Credential,
) => boolean
export const unambiguousEpisodes = (episodes: readonly EpisodeJson[]) => {
  const groups = Map.groupBy(episodes, (e) => e.code)
  return episodes.filter((e) => groups.get(e.code)?.length === 1)
}

type Position = NonNullable<Person['playbackPositions']>[number]
/** Where she stopped; `day` for a series known by her episodes alone. */
type Stop = Position & { day?: string }

/** When she stopped, as text that sorts: the day, then the instant. */
const stoppedOn = ({ at, day }: Stop) =>
  at === undefined
    ? {}
    : { stopped: { day: day ?? dayThere(at), at: day ? 0 : at } }

const yearAndRuntime = Effect.fnUntraced(function* (
  db: Connection,
  ids: readonly string[],
) {
  const rows = yield* db.all(
    `SELECT id, ano, duracao_min, ${animeSql('filmes')} FROM filmes WHERE id IN (SELECT value FROM json_each(?))`,
    JSON.stringify(ids),
  )
  return new Map(rows.map((row) => [text(row, 'id'), row]))
})

/** What the Finder's card draws its bar with (#1973): the year, the length
 * the player reported (the catalog's runtime once it finished or without
 * one) and whether she took it out of Continuar assistindo. */
function cardProgress(p: Position, row: Row | undefined) {
  const minutes = row && numOrNull(row, 'duracao_min')
  const lengthMs =
    (!p.completed && p.duration) || (minutes ? minutes * 60000 : undefined)
  return {
    year: row && numOrNull(row, 'ano'),
    ...animeOf(row ?? {}),
    lengthMs,
    dismissed: p.dismissed,
  }
}

/** On the Finder's home (#1973), a series she marked episodes of without
 * playing it here also continues: from the episode after her last one. */
const addWatchedShows = Effect.fnUntraced(function* (
  person: Person,
  household: string,
  positions: Stop[],
) {
  const { progress, caughtUp } = yield* progressNow({ person: person.slug })
  const { shows, finished } = progress
  const { same } = yield* otherReleases
  for (const show of shows) {
    if (person.playbackPositions?.some((p) => same(p.film, show.show))) continue
    positions.push({
      film: show.show,
      household,
      episode: show.last.episode,
      completed: true,
      position: 0,
      revision: 0,
      at: Date.parse(show.date),
      day: show.date,
    })
  }
  positions.sort((a, b) => (b.at ?? 0) - (a.at ?? 0))
  return new Map(
    [...shows, ...finished, ...caughtUp].map((s) => [s.show, s.last.episode]),
  )
})

/** The debrid key of each Casa with a series to continue, for whether
 * its next episode plays. */
const episodeCredentials = Effect.fnUntraced(function* (
  positions: readonly Position[],
) {
  const credentials = new Map<string, Credential>()
  for (const p of positions)
    if (p.episode && !credentials.has(p.household))
      credentials.set(p.household, yield* playingCredentialOf(p.household))
  return credentials
})

/** The Episode after what she finished may be one she stopped before (#3993). */
function keptProgress(finished: Position, episode: string) {
  const place = placeOf(finished, finished.household, episode)
  if (!place?.position) return
  const { position, duration } = place
  return { position, ...(duration && { lengthMs: duration }) }
}

/** Where she stopped the series' other Episodes, for a download of one of them. */
const otherPlaces = ({ places = [], household }: Position) => {
  const open = places.filter((p) => p.household === household && p.position)
  if (!open.length) return
  return {
    places: Object.fromEntries(open.map((p) => [p.episode, p.position])),
  }
}

/** A title she stopped in the middle of. */
interface Unfinished {
  id: string
  title: string
  household: string
  position: number
  year?: number | null
  anime?: true
  lengthMs?: number
  dismissed?: boolean
  unavailable?: true
  kind?: 'show'
  episode?: EpisodeJson & { code: string }
  /** Where she stopped its other Episodes, in ms, by their ids. */
  places?: Record<string, number>
  /** The last time she played it, or marked an episode: `at` is 0 where only the day is known. */
  stopped?: { day: string; at: number }
}

/** Only pauses in this Casa and in the visible catalogue can take precedence. */
function eligiblePause(
  place: EpisodePlace,
  household: string,
  byId: ReadonlyMap<string, EpisodeJson>,
) {
  if (place.household !== household || !place.position) return
  return byId.get(place.episode)
}

/** Offline checkpoints can arrive out of viewing order. Keep the first on ties. */
function pausedEpisode(point: Position, list: readonly EpisodeJson[]) {
  if (!point.places?.length) return
  const byId = new Map(list.map((episode) => [episode.episode, episode]))
  let latest: EpisodeJson | undefined
  let latestAt = -Infinity
  for (const place of point.places) {
    const episode = eligiblePause(place, point.household, byId)
    const at = place.at ?? 0
    if (!episode || at <= latestAt) continue
    latest = episode
    latestAt = at
  }
  return latest
}

/** A pause belongs to that episode, even before its premiere. Replaying an
 * earlier episode to the end must not undo later marks. */
function continueEpisode(
  point: Position,
  catalog: readonly EpisodeJson[],
  last: string | undefined,
  skipFiller: boolean | undefined,
  playable: (episode: EpisodeJson) => boolean,
) {
  const list = unambiguousEpisodes(catalog)
  const at = list.findIndex((e) => e.episode === point.episode)
  if (at < 0) return
  if (!point.completed) return list[at]
  const paused = pausedEpisode(point, list)
  if (paused) return paused
  const through = last
    ? Math.max(
        at,
        list.findIndex((e) => e.episode === last),
      )
    : at
  const follows = (e: EpisodeJson, i: number) =>
    followsEpisode(e, i, through, skipFiller)
  return list.find((e, i) => follows(e, i) && playable(e)) ?? list.find(follows)
}

function episodeAvailability(
  { household, film }: Stop,
  available: Availability | undefined,
  credentials: ReadonlyMap<string, Credential>,
) {
  if (!available) return () => true
  const credential = credentials.get(household) ?? null
  return (episode: EpisodeJson) =>
    available(household, film, episode.season!, episode.number!, credential)
}

/** Only an unstarted next episode can announce its air date. */
const addAirDates = Effect.fnUntraced(function* (cards: readonly Unfinished[]) {
  const today = yield* requestToday
  for (const card of cards) {
    const episode = card.episode
    if (!episode?.season || card.position || card.dismissed) continue
    const dated = (yield* episodeAirDates(card.id, [episode.season]))(episode)
    if (dated.airDate && dated.airDate > today) card.episode = dated
  }
})

const unfinished = Effect.fnUntraced(function* (
  person: Person,
  households: ReadonlySet<string>,
  available?: Availability,
  finderHousehold?: string,
  attendees: readonly string[] = [person.slug],
) {
  const { shown, same } = yield* otherReleases
  // A show she paused or left keeps its place, and is not one to continue (#4190).
  const stopped = yield* readShowStates(person.slug)
  // Saves are prepended: of two releases of a show (#3377), she continues the one she played last.
  const paused = (person.playbackPositions ?? []).filter(
    (p) =>
      (p.position > 0 || p.episode) &&
      households.has(p.household) &&
      !stopped.some((mark) => same(mark.show, p.film)),
  )
  const playing = new Map(
    paused.toReversed().map((p) => [shown(p.film), p.film]),
  )
  const positions: Stop[] = paused.filter(
    (p) => playing.get(shown(p.film)) === p.film,
  )
  const furthest = finderHousehold
    ? yield* addWatchedShows(person, finderHousehold, positions)
    : undefined
  if (!positions.length) return []
  const credentials = available
    ? yield* episodeCredentials(positions)
    : new Map<string, Credential>()
  const cards = yield* (yield* Sqlite).read((db) =>
    Effect.gen(function* () {
      const ids = positions.map((p) => p.film)
      const titles = yield* namesOf(db, ids)
      const byId = yield* yearAndRuntime(db, ids)
      const shows = positions.filter((p) => p.episode).map((p) => p.film)
      const read = yield* markedCatalog(db, shows, [person.slug])
      const visible = yield* episodeVisibility(db, shows, { attendees })
      function resumeTarget(
        p: Stop,
        playable: (episode: EpisodeJson) => boolean,
      ) {
        const id = p.film
        return continueEpisode(
          p,
          // Keep a pause even in a season to come (#4950).
          read(id).filter((e) => isShown(e) || e.episode === p.episode),
          furthest?.get(id),
          person.audioProfile?.skipFiller?.includes(id),
          playable,
        )
      }
      return positions.flatMap<Unfinished>((p) => {
        const { film: id, household, position } = p
        const named = titles.get(id)
        if (!named) return []
        const card = {
          id,
          ...named,
          position,
          household,
          ...(finderHousehold && {
            ...cardProgress(p, byId.get(id)),
            ...stoppedOn(p),
            ...otherPlaces(p),
          }),
        }
        if (!p.episode) return [card]
        const playable = episodeAvailability(p, available, credentials)
        // Manual marks and pauses keep their exact target for details.
        const advance = p.completed && p.day === undefined
        const episode = resumeTarget(p, (e) => !advance || playable(e))
        if (!episode?.code) return []
        const unavailable = !playable(episode)
        const item = { ...visible(episode), code: episode.code }
        const kept = p.completed && keptProgress(p, episode.episode)
        return [
          {
            ...card,
            ...kept,
            ...(unavailable && { unavailable: true }),
            kind: 'show',
            episode: item,
          },
        ]
      })
    }),
  )
  yield* addAirDates(cards)
  return cards
})

/** What she stopped in the middle of in the Casa, within what the youngest child of `attendees` may see. */
const startedIn = Effect.fnUntraced(function* (
  viewer: Person,
  household: string,
  available?: Availability,
  attendees: ReadonlyArray<string> = [viewer.slug],
) {
  return yield* forChildren(
    attendees,
    yield* unfinished(
      viewer,
      new Set([household]),
      available,
      household,
      attendees,
    ),
  )
})

const withTiles = Effect.fnUntraced(function* <
  T extends Omit<Unfinished, 'household'> & { household?: string },
>(entries: readonly T[]) {
  const tiles = yield* filmTileMeta(entries.map((e) => e.id))
  return entries.map((entry) => {
    const { stopped: _, ...shown } = entry
    return { ...shown, poster: tiles.find((t) => t.id === entry.id)?.poster }
  })
})

/** What she stopped in the middle of in each Casa she is in, the Casa she
 * played in last first, each title once. */
const startedEverywhere = Effect.fnUntraced(function* (
  person: Person,
  available?: Availability,
) {
  const played = (person.playbackPositions ?? [])
    .toSorted((a, b) => (b.at ?? 0) - (a.at ?? 0))
    .map((p) => p.household)
  const houses = (yield* readHouseholds)
    .filter((h) => h.members.includes(person.slug))
    .map((h) => h.slug)
    .toSorted((a, b) => rankOf(played, a) - rankOf(played, b))
  const entries = new Map<string, Unfinished>()
  for (const slug of houses)
    for (const entry of yield* startedIn(person, slug, available))
      if (!entries.has(entry.id)) entries.set(entry.id, entry)
  return [...entries.values()]
})

/** Her Continuar assistindo on the signed-in home (#2027): what the
 * Finder's home lists in each Casa she is in. */
export const unfinishedFilms = Effect.fnUntraced(function* (
  available?: Availability,
) {
  yield* signedIn
  const viewer = yield* reader
  const { shown } = yield* otherReleases
  const titles = yield* timedPart(
    'started',
    startedEverywhere(viewer, available),
  )
  const all = yield* timedPart(
    'progress',
    homeProgress(viewer, titles, [viewer.slug]),
  )
  const ordered = all.filter(({ id }) => !viewer.hiddenProgress?.has(shown(id)))
  const illustrated = yield* timedPart(
    'artwork',
    artwork(ordered.map((t) => t.id)),
  )
  const tiles = yield* timedPart('tiles', withTiles(ordered))
  return tiles.map(illustrated)
})

const rankOf = (order: readonly string[], slug: string) => {
  const at = order.indexOf(slug)
  return at < 0 ? order.length : at
}

const finderProgress = Effect.fnUntraced(function* (
  viewer: Person,
  household: string,
  available?: Availability,
  attendees?: ReadonlyArray<string>,
) {
  const { shown } = yield* otherReleases
  const titles = yield* startedIn(viewer, household, available, attendees)
  const ordered = yield* homeProgress(
    viewer,
    titles,
    attendees ?? [viewer.slug],
  )
  return yield* withTiles(
    ordered.map((t) => ({
      ...t,
      household: t.household ?? household,
      ...(viewer.hiddenProgress?.has(shown(t.id)) && { dismissed: true }),
    })),
  )
})

/** Whose titles a device or the Casa's browser asks for: a profile of the
 * Casa and, in a group, who is with her (`attendees`). */
export interface ProfileAsked {
  readonly access: GroupAccess
  readonly person: string
  readonly attendees?: readonly string[]
}

/** The Pessoa who asks and what she stopped in the middle of: the one whose
 * profile is in use (`reader`) in all her Casas, or a profile in the Casa of its access. */
export const startedTitles = Effect.fnUntraced(function* (
  profile: ProfileAsked | null,
  available?: Availability,
) {
  if (profile === null) {
    yield* signedIn
    const viewer = yield* reader
    const started = yield* startedEverywhere(viewer, available)
    return { viewer, attendees: [viewer.slug], started }
  }
  const { access, person, attendees = [person] } = profile
  const { h, members } = yield* playbackGroup(access, [person], '')
  if (!attendees.includes(person) || !includesAll(members, attendees))
    return yield* invalid()
  const viewer = members.find((m) => m.slug === person)!
  const started = yield* startedIn(viewer, h.slug, available, attendees)
  return { viewer, attendees, started }
})

export const toWatch = (request?: ToWatchRequest, available?: Availability) =>
  watchPage((profile) => startedTitles(profile, available), request)

export const sharedProgress = Effect.fnUntraced(function* (
  access: BrowserAccess,
  person: string,
  available?: Availability,
) {
  const { h, members } = yield* playbackGroup(access, [person], '')
  return yield* finderProgress(
    members.find((m) => m.slug === person)!,
    h.slug,
    available,
  )
})

/** Hide a work for the chooser only. A manual tracker needs no Casa. */
export const dismissPlayback = Effect.fnUntraced(function* (
  access: PlaybackAccess | null,
  person: string,
  film: string,
) {
  return yield* (yield* DataStore).transaction(
    { author: ENGINE_AUTHOR, message: 'Hide from Continue watching' },
    Effect.fnUntraced(function* (db: Connection) {
      if (access === null) yield* signedIn
      const viewer =
        access === null
          ? yield* reader
          : (yield* playbackGroup(access, [person], '')).members.find(
              (m) => m.slug === person,
            )!
      if (viewer.slug !== person) return yield* denied()
      yield* targetLabel(db, film)
      const work = db.releases().shown(film)
      const hiddenProgress = new Map(viewer.hiddenProgress)
      hiddenProgress.set(work, yield* Clock.currentTimeMillis)
      yield* savePerson({ ...viewer, hiddenProgress })
      return { film }
    }),
  )
})

export const tvShelves = Effect.fnUntraced(function* (
  token: string,
  person: string,
  available?: Availability,
  attendees?: ReadonlyArray<string>,
) {
  const { h, members } = yield* paired(token)
  const home = yield* memberShelves(h, members, person, available, attendees)
  const watching = members.filter((m) =>
    (attendees ?? [person]).includes(m.slug),
  )
  const badged = yield* timedPart('finderBadges', withBadges(home, watching))
  return { ...badged, unfinished: yield* withScenes(badged.unfinished) }
})

/** Gives each of the titles `ids` its card's badge (#3960), for the TV alone.
 * Kept, as the rows are, while the titles, the taste of who watches and the
 * new Episódios are the same: these are read each time, as they end with the
 * day and with what she sees (#3961). */
const badgesOf = Effect.fnUntraced(function* (
  ids: readonly string[],
  watching: readonly Person[],
) {
  const sessions = new Set<string>()
  for (const { slug } of watching)
    for (const id of yield* attendedSessions(slug)) sessions.add(id)
  const news = yield* newEpisodes(ids, watching)
  const badges = yield* sharedRead(
    'cardBadges',
    [ids, watching.map((m) => [m.slug, digestWithoutPlayback(m)]), [...news]],
    cardBadges(ids, watching, news),
    {
      scope: {
        catalog: true,
        sessions: [...sessions],
        outsideDocument: watching.map((m) => m.slug),
        households: false,
      },
      perViewer: false,
      clone: false,
    },
  )
  return <T extends { id: string }>(film: T) => {
    const badge = badges.get(film.id)
    return badge ? { ...film, badge } : film
  }
})

/** The home with the badge of each card. */
const withBadges = Effect.fnUntraced(function* (
  home: Effect.Success<ReturnType<typeof memberShelves>>,
  watching: readonly Person[],
) {
  const { unfinished, shelves } = home
  const badged = yield* badgesOf(
    [...unfinished, ...shelves.flatMap((row) => row.films)].map(({ id }) => id),
    watching,
  )
  return {
    ...home,
    unfinished: unfinished.map(badged),
    shelves: shelves.map((row) => ({ ...row, films: row.films.map(badged) })),
  }
})

/** Each series with the picture of the episode its card names (#3962), the
 * one OK plays, when a page or the player had its season read. One hidden
 * for spoilers keeps the title's picture (#4224). */
const withScenes = <
  T extends { id: string; dismissed?: boolean; episode?: EpisodeJson },
>(
  titles: readonly T[],
) =>
  Effect.forEach(titles, (title) => {
    const { season, number, hidden } = title.episode ?? {}
    if (title.dismissed || hidden || season == null || number == null)
      return Effect.succeed(title)
    return Effect.map(keptStill(title.id, { season, number }), (scene) =>
      scene === null ? title : { ...title, scene },
    )
  })

export const sharedShelves = Effect.fnUntraced(function* (
  access: HouseholdAccess,
  person: string,
  unlock = '',
  available?: Availability,
  attendees?: ReadonlyArray<string>,
) {
  const h = yield* sharedHousehold(access)
  const members = yield* currentMembers(h)
  const { locked } = yield* lockedProfiles(members, access.session, [unlock])
  if (locked.has(person)) return yield* invalidPin()
  return yield* memberShelves(h, members, person, available, attendees)
})

/** The home's rows after her shelves (#1953): Para você with its
 * trailer, the Lançamentos and the Estreias de séries (#4087) her age allows
 * (#1957), and the Séries. */
type Card = ReturnType<typeof card> & {
  /** The season the card stands for, on a new one (#4087). */
  readonly newSeason?: number
}

const homeSections = Effect.fnUntraced(function* (
  rows: readonly { slug: string; title: string; films: readonly Card[] }[],
  shows: readonly (Card & { kind: 'show' })[],
  maxRating: ClassIndRating | undefined,
  person: string,
) {
  const releasing = yield* homeReleases
  const opening = yield* homeOpenings(person)
  const kept =
    maxRating &&
    (yield* allowedTitles(
      [...releasing, ...opening].map((f) => f.id),
      maxRating,
    ))
  const allowed = (films: readonly Card[]) =>
    kept ? films.filter((f) => kept.has(f.id)) : films
  const openings = allowed(opening).slice(0, HOME_OPENINGS)
  const lead = rows.find((row) => row.slug === 'para-voce')
  const trailed = lead && { ...lead, films: yield* withTrailer(lead.films) }
  return [
    ...rows.map((row) => (row === lead && trailed ? trailed : row)),
    { slug: 'lancamentos', title: 'Lançamentos', films: allowed(releasing) },
    { slug: 'series', title: 'Séries para você', films: shows },
    // After the Séries: an app from before this row takes the first row of
    // shows for them. Each client puts it in its place (`orderedShelves`).
    ...(openings.length > 0
      ? [{ slug: 'estreias', title: 'Estreias de séries', films: openings }]
      : []),
  ]
})

/** Her rows, or in a group's home the chooser's (`person`) with the
 * group's `attendees`: the youngest child among them sets the limit, so a
 * row never shows what the group may not play (#1957). */
const viewerSections = Effect.fnUntraced(function* (
  viewer: Person,
  attendees: readonly string[],
) {
  const person = viewer.slug
  // A child's shelves keep only what her age allows (#1957).
  const limit =
    attendees.length > 1
      ? yield* groupLimit(attendees)
      : profileLimit(viewer, yield* requestToday)
  const titles = yield* homeTitles(viewer, limit, true)
  const rows = titles.shelves.map(({ slug, title, films }) => ({
    slug,
    title,
    films: films.map((f) => ({
      ...card(f),
      ...predictionOf(f, person),
    })),
  }))
  const shows = titles.shows.map((f) => ({ ...card(f), kind: 'show' as const }))
  const sections = yield* timedPart(
    'finderSections',
    homeSections(rows, shows, limit?.maxRating, person),
  )
  return { sections, pages: titles.shelves }
})

/** The key of a row that is no Prateleira. */
const sectionKey = (slug: string) => {
  if (slug === 'series') return 'series' as const
  return slug === 'estreias' ? ('openings' as const) : ('releases' as const)
}

/** The same eligible rows as the Casa, plus the page totals the site needs. */
export const accountShelves = Effect.fnUntraced(function* (person: string) {
  const viewer = yield* resolvePerson(person)
  const { sections, pages } = yield* viewerSections(viewer, [viewer.slug])
  // A home opens on the first film of a row, drawn large (#2830).
  const illustrated = yield* artwork(
    sections.flatMap((row) => row.films.slice(0, 1)).map((film) => film.id),
  )
  return sections.map((row) => {
    const page = pages.find((p) => p.slug === row.slug)
    return {
      ...row,
      films: row.films.map(illustrated),
      key: page?.key ?? sectionKey(row.slug),
      total: page?.total ?? row.films.length,
    }
  })
})

/** How many homes are computed before the deploy's swap: each costs some
 * 13 s of the VPS's one vCPU, and these hold it. */
const HOMES_BEFORE_SWAP = 5

/** The Pessoas with a taste, who last gave a Nota, listed or watched a film
 * first. */
const RECENT_TASTE = `SELECT pessoa FROM (
    SELECT pessoa, data FROM notas
    UNION ALL SELECT pessoa, data FROM watchlist
    UNION ALL SELECT pessoa, data FROM ja_visto
  ) GROUP BY pessoa ORDER BY max(data) DESC, pessoa`

const recentTaste = Effect.gen(function* () {
  const rows = yield* (yield* Sqlite).read((db) => db.all(RECENT_TASTE))
  return rows.map((row) => text(row, 'pessoa'))
})

/** Computes today's home rows of `people`, one at a time (#2795), so their
 * first load finds them ready. One whose rows fail is skipped. Gives how
 * many homes are ready. */
const warmHomesOf = Effect.fnUntraced(function* (people: readonly string[]) {
  const { today } = yield* Run
  let ready = 0
  for (const person of people) {
    const titles = Effect.gen(function* () {
      const viewer = yield* resolvePerson(person)
      return yield* makeHome(viewer, profileLimit(viewer, today))
    }).pipe(readBy(person))
    if (yield* Effect.isSuccess(titles)) ready++
  }
  return ready
})

/** The homes of the Pessoas most active, before the swap. */
export const warmHomes = Effect.flatMap(recentTaste, (people) =>
  warmHomesOf(people.slice(0, HOMES_BEFORE_SWAP)),
)

/** The homes left, once the app serves (#3168): a release empties the
 * cache, and each of these Pessoas waited some 20 s for her rows after it. */
export const warmOtherHomes = Effect.flatMap(recentTaste, (people) =>
  warmHomesOf(people.slice(HOMES_BEFORE_SWAP)),
)

/** Reads each Pessoa's taste neighbours on the app's own thread (#3168):
 * the homes read them in the worker's, which ends with the job, and her
 * first title page then read them again. Gives how many were read. */
export const warmTastes = Effect.gen(function* () {
  const { today } = yield* Run
  const { weights } = yield* Environment
  const sqlite = yield* Sqlite
  let ready = 0
  for (const person of yield* recentTaste) {
    const read = sqlite.read((db) => warmTaste(db, person, weights, today))
    if (yield* Effect.isSuccess(read)) ready++
  }
  return ready
})

/** When each day's homes are computed ahead, in São Paulo: as the day turns,
 * since yesterday's rows end with it and whoever is up waited some 20 s for
 * hers (#3166), and past the nightly backup and the evening's last Nota,
 * which costs only the homes that changed since. */
const WARM_HOURS = [0, 5]

/** Past the hour, as a timer may ring just before it, still yesterday. */
const WARM_MARGIN_MS = 1000

/** Every home, and the taste neighbours, at each of `WARM_HOURS`, forever,
 * each in a request of its own; `report` hears how many homes are ready. */
export const warmHomesDaily = (report: (ready: number) => void) =>
  Effect.forever(
    Effect.gen(function* () {
      const now = yield* Clock.currentTimeMillis
      const next = Math.min(...WARM_HOURS.map((hour) => delayToHour(now, hour)))
      yield* sleepWithoutHolding(next + WARM_MARGIN_MS)
      yield* warmTastes.pipe(
        Effect.andThen(Effect.flatMap(recentTaste, warmHomesOf)),
        // Shared with the caller otherwise, whose day is the app's start.
        Effect.provide(Run.layer, { local: true }),
        Effect.map(report),
        Effect.catchCause((cause) =>
          Effect.logError('home: the daily warm-up failed', cause),
        ),
      )
    }),
  )

const memberShelves = Effect.fnUntraced(function* (
  h: Household,
  members: readonly Person[],
  person: string,
  available?: Availability,
  attendees: ReadonlyArray<string> = [person],
) {
  const viewer = members.find((p) => p.slug === person)
  if (!viewer) return yield* invalid()
  const slugs = new Set(members.map((p) => p.slug))
  if (!attendees.includes(person) || attendees.some((a) => !slugs.has(a)))
    return yield* invalid()
  const { sections } = yield* viewerSections(viewer, attendees)
  const progress = yield* timedPart(
    'finderProgress',
    finderProgress(viewer, h.slug, available, attendees),
  )
  const ids = [...progress, ...sections.flatMap((row) => row.films)].map(
    (item) => item.id,
  )
  const illustrated = yield* timedPart('finderArtwork', artwork(ids))
  return {
    person,
    unfinished: progress.map(illustrated),
    shelves: sections.map((row) => ({
      ...row,
      films: row.films.map(illustrated),
    })),
  }
})

/** The title behind a profile of the TV's "Quem vai assistir?" (#3971): the
 * first of her Para você nobody of the Casa is watching, by its name and wide
 * picture alone. A profile with a PIN has it too, before the PIN, by the
 * Owner's choice: nothing else of hers may join this answer. */
export const tvProfileTitle = Effect.fnUntraced(
  function* (token: string, person: string) {
    const { all } = yield* paired(token)
    const viewer = all.find((p) => p.slug === person)
    if (!viewer) return yield* invalid()
    const { shown } = yield* otherReleases
    const watching = new Set(
      all.flatMap((p) =>
        (p.playbackPositions ?? [])
          .filter((point) => !point.dismissed)
          .map((point) => shown(point.film)),
      ),
    )
    const limit = profileLimit(viewer, yield* requestToday)
    const { shelves: rows } = yield* homeTitles(viewer, limit)
    const first = rows
      .find((row) => row.key === 'for_you')
      ?.films.find((film) => !watching.has(shown(film.id)))
    if (!first) return {}
    const { title, backdrop } = (yield* artwork([first.id]))(first)
    return backdrop ? { title, backdrop } : {}
  },
  (made, _token, person) => readBy(person)(made),
)

export type BrowserAccess = HouseholdAccess & {
  browser: string
  proofs?: ReadonlyMap<string, string>
}
export type GroupAccess = string | BrowserAccess

const roster = Effect.fnUntraced(function* (
  h: Household,
  binding: string,
  proofs: string[],
) {
  const all = yield* currentMembers(h)
  const { locked, pins } = yield* lockedProfiles(all, binding, proofs)
  const members = all.filter((p) => !locked.has(p.slug))
  return { h, all, locked, pins, members }
})

export const groupMembers = Effect.fnUntraced(function* (access: GroupAccess) {
  if (typeof access === 'string') return yield* paired(access)
  const h = yield* sharedHousehold(access)
  const proofs = [...(access.proofs?.values() ?? [])]
  return {
    ...(yield* roster(h, access.session, proofs)),
    id: 'web-' + digest(access.browser),
  }
})

/** What a group's request may add to who is in it. */
type GroupOptions = Omit<
  RecommendSessionRequest,
  | 'attendees'
  | 'household'
  | 'householdFilled'
  | 'nominate'
  | 'bringBack'
  | 'refillComments'
>

/** The group `attendees` as the device of `token` may ask for it: the members
 * of the Casa, the request within the youngest child's limit, and `as`, which
 * runs it for the Dono who opens it. The Sessão and its preparation ask the
 * same (#4869). */
const groupRequest = Effect.fnUntraced(function* (
  token: GroupAccess,
  attendees: readonly string[],
  options: GroupOptions = {},
) {
  const { h, all: members, locked, id } = yield* groupMembers(token)
  if (attendees.some((id) => locked.has(id))) return yield* invalidPin()
  const dono =
    members.find((p) => p.owner && attendees.includes(p.slug)) ??
    members.find((p) => p.owner)
  if (!dono || attendees.length < 2 || !includesAll(members, attendees))
    return yield* invalid()
  const limit = yield* groupLimit(attendees)
  const filters = limit && {
    ...options.filters,
    maxAgeRating: stricterRating(
      options.filters?.maxAgeRating,
      limit.maxRating,
    ),
  }
  const request: RecommendSessionRequest = {
    ...options,
    ...(filters && { filters }),
    household: h.slug,
    attendees,
  }
  return {
    members,
    limit,
    request,
    as: <A, E, R>(effect: Effect.Effect<A, E, R>) =>
      effect.pipe(
        Effect.provideService(Owner, dono.slug),
        Effect.provideService(OpeningTv, id),
      ),
  }
})

/** Makes what Início of a group waits for, its recommendation and the
 * `chooser`'s rows, while she still looks at who is in (#4869). It writes
 * nothing: the Sessão opens with `tvSession`, which takes the list. */
export const prepareTvHome = Effect.fnUntraced(function* (
  token: GroupAccess,
  {
    attendees,
    chooser,
  }: { readonly attendees: readonly string[]; readonly chooser: string },
) {
  const group = yield* groupRequest(token, attendees)
  const viewer = group.members.find((p) => p.slug === chooser)
  if (!viewer || !attendees.includes(chooser)) return yield* invalid()
  // One that fails leaves the other: a list is refused while another is made.
  const [list, rows] = yield* Effect.all(
    [
      Effect.result(group.as(prepareSession(group.request))),
      Effect.result(makeHome(viewer, group.limit).pipe(readBy(chooser))),
    ],
    { concurrency: 'unbounded' },
  )
  // Both fail with one answer, which says why the rows did.
  if (Result.isFailure(rows) && Result.isFailure(list))
    yield* notMade("the group's list", list.failure)
  yield* Effect.fromResult(rows)
  return yield* Effect.fromResult(list)
})

/** Makes the rows of each of `attendees` again after their Sessão opened
 * (#4869): it changes what their homes read, and the next one to come to hers
 * waited 14 to 20 s on the VPS. The `chooser`'s go first and as the group's
 * home asks for them, so her own request takes these. A newer Sessão of the
 * Casa ends this at the home it is making (#4864). Gives how many are made. */
export const remakeTvHomes = Effect.fnUntraced(function* (
  token: GroupAccess,
  {
    attendees,
    chooser,
  }: { readonly attendees: readonly string[]; readonly chooser: string },
) {
  const { limit, request } = yield* groupRequest(token, attendees)
  if (!attendees.includes(chooser)) return yield* invalid()
  const { today } = yield* Run
  const { place, newest } = (yield* ResultCache).homes
  const mine = {}
  const casa = request.household ?? ''
  const made = new Set<string>()
  const make = Effect.fnUntraced(function* (person: string, inGroup: boolean) {
    if (newest.get(casa) !== mine) return
    const viewer = yield* resolvePerson(person)
    yield* makeHome(viewer, inGroup ? limit : profileLimit(viewer, today)).pipe(
      readBy(person),
    )
    made.add(person)
  })
  const others = attendees.filter((person) => person !== chooser)
  const homes = [
    make(chooser, true),
    ...others.map((person) => make(person, false)),
    // Beside a child, her own home has other rows than the group's.
    make(chooser, false),
  ]
  newest.set(casa, mine)
  yield* Effect.forEach(homes, (home) =>
    place
      .withPermits(1)(homeBehind(home))
      .pipe(Effect.catch((error) => notMade('one of a group', error))),
  ).pipe(
    Effect.ensuring(
      Effect.sync(() => {
        if (newest.get(casa) === mine) newest.delete(casa)
      }),
    ),
  )
  return made.size
})

export const tvSession = Effect.fnUntraced(function* (
  token: GroupAccess,
  attendees: readonly string[],
  options: GroupOptions = {},
) {
  const { members, request, as } = yield* groupRequest(
    token,
    attendees,
    options,
  )
  const result = yield* as(recommendSession(request))
  const ids = result.films.map((film) => film.id)
  const films = (yield* withTrailer(result.films.map(card))).map(
    yield* artwork(ids),
  )
  // The site's cards have none.
  const badged =
    typeof token === 'string' &&
    (yield* timedPart(
      'finderBadges',
      badgesOf(
        ids,
        members.filter((m) => attendees.includes(m.slug)),
      ),
    ))
  return {
    session: result.session.id,
    films: badged ? films.map(badged) : films,
    warnings: result.warnings,
  }
})

const sameGroup = (actual: readonly string[], expected: readonly string[]) =>
  expected.length >= 2 &&
  expected.length === actual.length &&
  actual.every((person) => expected.includes(person))

const openGroup = Effect.fnUntraced(function* (
  group: Effect.Success<ReturnType<typeof groupMembers>>,
  session: string,
  expected?: readonly string[],
) {
  const open = yield* readOpenSession(session, 'A Sessão já terminou.')
  const attendees = sessionAttendees(open.front)
  if (attendees.some((id) => group.locked.has(id))) return yield* invalidPin()
  if (
    open.front.get('household') !== group.h.slug ||
    open.front.get('tv_device') !== group.id ||
    (group.id.startsWith('web-') && open.front.has('versions')) ||
    !includesAll(group.members, attendees) ||
    (expected && !sameGroup(attendees, expected))
  )
    return yield* invalid()
  return open
})

export const restoreGroup = Effect.fnUntraced(function* (
  access: BrowserAccess,
  session: string,
  attendees: readonly string[],
) {
  yield* openGroup(yield* groupMembers(access), session, attendees)
})

export const tvTonight = Effect.fnUntraced(function* (
  token: GroupAccess,
  session: string,
  film: string,
  attendees?: readonly string[],
) {
  return yield* (yield* DataStore).transaction(
    { author: ENGINE_AUTHOR, message: 'confirm tonight on TV' },
    Effect.fnUntraced(function* () {
      if (typeof token !== 'string' && !attendees) return yield* invalid()
      const group = yield* groupMembers(token)
      const open = yield* openGroup(group, session, attendees)
      yield* confirmOpenTonight({ session, film }, open, 'tv')
      return { session, film }
    }),
  )
})

export interface TvViewer {
  readonly person: string
  readonly rating?: number
}

const TV_DAYS_BACK = 7
const validDay = (day: string, today: string) =>
  day <= today && pyIsoDate(day) === day
const validRating = ({ rating: n }: TvViewer) =>
  n === undefined || (Number.isInteger(n) && n >= 1 && n <= 10)

/** A later Nota edits the day's Assistida. A retry without it preserves it. */
const viewing = Effect.fnUntraced(function* (
  { same }: OtherReleases,
  person: Person,
  film: string,
  label: string,
  day: string,
  score?: number,
) {
  const rating = score === undefined ? null : score / 2
  const previous = (yield* items(person, 'seen')).find(
    (s) => same(s.target, film) && s.watched === day && s.source === source,
  )
  if (previous)
    return rating === null || previous.rating === rating
      ? null
      : yield* replaceItem(person, 'seen', previous, { ...previous, rating })
  const seen = { date: day, watched: day, source, target: film, label, rating }
  return (yield* addItem(person, 'seen', seen)).person
})

// A device proves its grant. A personal session only ever speaks for
// its signed-in member. Recheck membership inside each write transaction.
type Checkpoints = { checkpoint?: string; previous?: string }
type PlaybackAccess =
  | string
  | ((BrowserAccess | { household: string }) & Checkpoints)

const groupAccess = (access: PlaybackAccess): access is GroupAccess =>
  typeof access === 'string' || 'browser' in access

const playbackGroup = Effect.fnUntraced(function* (
  access: PlaybackAccess,
  attendees: readonly string[],
  session: string | undefined,
  onMismatch: typeof invalid = invalid,
) {
  if (groupAccess(access)) {
    const group = yield* groupMembers(access)
    if (attendees.some((id) => group.locked.has(id))) return yield* invalidPin()
    if (!includesAll(group.members, attendees)) return yield* onMismatch()
    if (typeof access === 'string') return group
    if (session === undefined) return yield* invalid()
    if (session !== '') yield* openGroup(group, session, attendees)
    else if (attendees.length !== 1) return yield* invalid()
    return group
  }
  yield* signedIn
  const owner = yield* reader
  const h = yield* visible(access.household, owner)
  if (!includesAll([owner], attendees)) return yield* denied()
  return { h, members: [owner] }
})

export const tvWatched = Effect.fnUntraced(function* (
  access: PlaybackAccess,
  film: string,
  viewers: readonly TvViewer[],
  day?: string,
  session?: string,
) {
  const today = yield* requestToday
  return yield* (yield* DataStore).transaction(
    { author: ENGINE_AUTHOR, message: 'record TV viewing' },
    Effect.fnUntraced(function* (db: Connection) {
      const attendees = viewers.map((v) => v.person)
      const { members } = yield* playbackGroup(access, attendees, session)
      const watched = day ?? today
      const age = (Date.parse(today) - Date.parse(watched)) / 86400000
      if (!validDay(watched, today) || age > TV_DAYS_BACK)
        return yield* invalid()
      if (!/^tt\d+$/.test(film)) return yield* invalid()
      if (!viewers.every(validRating)) return yield* invalid()
      const label = yield* targetLabel(db, film)
      for (const { person, rating } of viewers) {
        const member = members.find((p) => p.slug === person)!
        const updated = yield* viewing(
          db.releases(),
          member,
          film,
          label,
          watched,
          rating,
        )
        if (!updated) continue
        const key = film + ':' + watched
        const saved =
          rating === undefined ? updated : yield* onlineRating(updated, key)
        yield* savePersonAndSync(db, saved)
      }
      return { film, watched }
    }),
  )
})

type EpisodeReport = EpisodeTarget & { completed?: boolean; session?: string }

const positionTarget = Effect.fnUntraced(function* (
  db: Connection,
  film: string,
  target?: EpisodeReport,
) {
  const kind = target ? 'show' : 'film'
  const sql = 'SELECT 1 FROM filmes WHERE id=? AND kind=?'
  if (!/^tt\d{7,10}$/.test(film) || !(yield* db.get(sql, film, kind)))
    return yield* invalid()
  if (!target) return
  const list = unambiguousEpisodes(yield* orderedEpisodes(db, film))
  const now = (yield* currentEpisodes(db, [target.episode]))(target.episode)
  const item = list.find((e) => e.episode === now)
  // One that got its IMDb id (#4083) may have another number at IMDb.
  const moved = now !== target.episode
  if (
    !item ||
    (!moved && (item.number !== target.number || item.season !== target.season))
  )
    return yield* invalid()
  return item
})

type Point = NonNullable<Person['playbackPositions']>[number]
function withPoint(viewer: Person, point: Point) {
  const rest =
    viewer.playbackPositions?.filter((p) => p.film !== point.film) ?? []
  return { ...viewer, playbackPositions: [point, ...rest] }
}
const positionOf = (p: Person, film: string) =>
  p.playbackPositions?.find((e) => e.film === film)

/** The Episodes at the start, finished or not, whose last time is kept: an older pause of one may still come from
 * a device that was offline. The document is written every few seconds, so not all of them stay. */
const STARTS_KEPT = 20
const bounded = (places: readonly EpisodePlace[]) => {
  let starts = 0
  return places.filter((p) => p.position > 0 || ++starts <= STARTS_KEPT)
}

/** Where she stopped each Episode of the series, the last she played included. */
function placesOf(point: Point | undefined): readonly EpisodePlace[] {
  const {
    episode,
    household,
    position,
    at,
    duration,
    places = [],
  } = point ?? {}
  if (!episode || !household || position === undefined) return places
  return [{ episode, household, position, at, duration }, ...places]
}
/** She plays `point` now, and the series' other Episodes keep their places (#3993). */
function withEpisode(viewer: Person, point: Point) {
  const places = placesOf(positionOf(viewer, point.film)).filter(
    (p) => p.episode !== point.episode,
  )
  return withPoint(
    viewer,
    point.episode && places.length
      ? { ...point, places: bounded(places) }
      : point,
  )
}
/** Playing an Episode ends her Pausado or Larguei of the series (#4190), unless she said it after she played, as an
 * offline device may tell. */
const endByPlaying = (
  db: Connection,
  person: string,
  {
    film,
    episode,
    position,
    completed,
    at,
  }: Omit<Point, 'household' | 'revision'>,
) =>
  !episode || at === undefined || !(position > 0 || completed)
    ? Effect.void
    : endShowStates(
        person,
        (mark) => db.releases().same(mark.show, film) && at > mark.at,
      )

/** Where she stopped an Episode that is not the last she played. */
const placeOf = (
  point: Point | undefined,
  household: string,
  episode: string | undefined,
) =>
  point?.places?.find((p) => p.episode === episode && p.household === household)
/** Where the title, or this Episode of it, goes on from in the Casa. */
const idOf = (item: { readonly episode: string } | undefined | null) =>
  item?.episode

function startOf(
  point: Point | undefined,
  household: string,
  episode?: string,
) {
  if (point?.household === household && point.episode === episode)
    return point.position
  return placeOf(point, household, episode)?.position ?? 0
}

function validPosition(ms: number | undefined, done = false): ms is number {
  if (ms === undefined || !Number.isSafeInteger(ms)) return false
  return done ? ms === 0 : ms >= 0 && ms <= 2147483647
}

/** Whether the writer saw the revisions as they are, or, superseding its
 * own unacknowledged pause, as they were one write ago. */
function currentRevisions(
  revisions: readonly number[],
  expected: readonly number[] | undefined,
  follows: boolean,
) {
  const matches = (offset: number) =>
    expected?.length === revisions.length &&
    revisions.every((r, i) => r === expected[i] + offset)
  return matches(0) || (follows && matches(1))
}

/** A position the player may report, and the length it played, when it
 * says one: never 0 (#1973). */
function validReport(
  position: number | undefined,
  completed?: boolean,
  duration?: number,
): position is number {
  if (duration !== undefined && (!validPosition(duration) || duration === 0))
    return false
  return validPosition(position, completed)
}

/** Whether the last report of every viewer is the one that left
 * `checkpoint`. */
const isLast = (
  saved: readonly (Point | undefined)[],
  household: string,
  checkpoint: string | undefined,
) =>
  !!checkpoint &&
  saved.every((p) => p?.household === household && p.checkpoint === checkpoint)

/** Whether every viewer still has the report that left `receipt`, saved over
 * the revisions it expected. */
function isReceived(
  saved: readonly (Point | undefined)[],
  household: string,
  receipt: string | undefined,
  expected: readonly number[] | undefined,
) {
  if (!receipt || expected?.length !== saved.length) return false
  return saved.every(
    (p, i) =>
      p?.household === household &&
      p.checkpoint === receipt &&
      p.revision === expected[i] + 1,
  )
}

/** Without an episode runtime the historical fallback only gates completion. */
function isPlayedThrough(duration: number, minutes?: number | null) {
  return duration >= (minutes ? minutes * 6000 : 90_000)
}

const runtimeOf = Effect.fnUntraced(function* (
  db: Connection,
  { film, episode }: { film: string; episode?: string },
) {
  const table = episode === undefined ? 'filmes' : 'episodios'
  const row = yield* db.get(
    `SELECT duracao_min FROM ${table} WHERE id=?`,
    episode ?? film,
  )
  return row && numOrNull(row, 'duracao_min')
})

/** A short substitute must not replace a pause, even before it ends. */
const playbackCompletion = Effect.fnUntraced(function* (
  db: Connection,
  played: { film: string; episode?: string },
  ended: boolean | undefined,
  duration: number | undefined,
) {
  if (duration === undefined || (!played.episode && !ended)) return ended
  const minutes = yield* runtimeOf(db, played)
  if (played.episode && minutes)
    return isShortEpisode(duration, minutes) ? ('ignore' as const) : ended
  return ended && isPlayedThrough(duration, minutes)
})

/** Saves `point` for each viewer, under the revision of their place in the
 * list. */
const savePoints = Effect.fnUntraced(function* (
  db: Connection,
  viewers: readonly Person[],
  point: Omit<Position, 'revision'>,
  revisions: readonly number[],
) {
  for (const [i, viewer] of viewers.entries()) {
    yield* savePerson(
      withEpisode(restoreProgress(viewer, db.releases().shown(point.film)), {
        ...point,
        revision: revisions[i],
      }),
    )
    yield* endByPlaying(db, viewer.slug, point)
  }
})

// Revisions always follow attendee order, independent of the starting point.
// A closing page can supersede its own unacknowledged pause by ID, never another device's write.
export const tvPosition = Effect.fnUntraced(function* (
  access: PlaybackAccess,
  attendees: readonly string[],
  film: string,
  position?: number,
  expected?: readonly number[],
  selection?: EpisodeReport | string,
  chooser = attendees[0],
  duration?: number,
  deviceCheckpoint?: string,
) {
  const session = typeof selection === 'string' ? selection : selection?.session
  const target = typeof selection === 'object' ? selection : undefined
  const ended = target?.completed
  const ids = typeof access === 'string' ? null : access
  const browser = ids && 'browser' in ids ? ids.browser : undefined
  const scoped = (id?: string) =>
    id && digest(JSON.stringify([browser, session, film, target?.episode, id]))
  const previous = scoped(ids?.previous)
  // A paired device retries the exact request after a lost reply. Bind the
  // receipt to its grant, ordered group and sample, including the old revisions.
  const receipt =
    typeof access === 'string' && deviceCheckpoint && target
      ? digest(
          JSON.stringify([
            access.split('.').slice(0, 2),
            deviceCheckpoint,
            attendees,
            chooser,
            film,
            target.episode,
            target.season,
            target.number,
            ended,
            position,
            duration,
            expected,
          ]),
        )
      : undefined
  const checkpoint = receipt ?? scoped(ids?.checkpoint)
  const reading = position === undefined && !ended
  const run = Effect.fnUntraced(function* (db: Connection) {
    const { h, members } = yield* playbackGroup(access, attendees, session)
    const item = yield* positionTarget(db, film, target)
    const viewers = attendees.map((id) => members.find((p) => p.slug === id)!)
    const saved = viewers.map((p) => positionOf(p, film))
    const revisions = saved.map((p) => p?.revision ?? 0)
    const index = attendees.indexOf(chooser)
    if (index < 0) return yield* invalid()
    const episode = idOf(item)
    const start = startOf(saved[index], h.slug, episode)
    if (reading)
      return { result: { film, position: start, revisions }, due: undefined }
    if (!validReport(position, ended, duration))
      return yield* engineError(
        'invalid_usage',
        'Confira a posição e a duração.',
        'invalid_progress',
      )
    if (isReceived(saved, h.slug, receipt, expected))
      return { result: { film, position, revisions }, due: undefined }
    const follows = isLast(saved, h.slug, previous)
    if (!currentRevisions(revisions, expected, follows))
      return yield* engineError(
        'invalid_usage',
        'A posição mudou.',
        'stale_revisions',
      )
    const completed = yield* playbackCompletion(
      db,
      { film, episode },
      ended,
      duration,
    )
    if (completed === 'ignore')
      return { result: { film, position: start, revisions }, due: undefined }
    const next = revisions.map((r) => r + 1)
    const at = yield* Clock.currentTimeMillis
    const progress = { episode, completed, checkpoint, at, duration }
    const point = { film, household: h.slug, position, ...progress }
    yield* savePoints(db, viewers, point, next)
    const added =
      completed && (yield* recordEpisode(db, attendees, film, item, at))
    const due = added ? { person: viewers[0], history: [added] } : undefined
    return { result: { film, position, revisions: next }, due }
  })
  const write = { author: ENGINE_AUTHOR, message: 'TV playback position' }
  const { result, due } = yield* reading
    ? (yield* Sqlite).read(run)
    : (yield* DataStore).transaction(write, run)
  if (groupAccess(access) || !due) return result
  const { person, history } = due
  const warnings = yield* sendEpisodesToTrakt(person, { history, ratings: [] })
  return warnings.length ? { ...result, warnings } : result
})

/** Saved positions across the viewer's Casas, including dismissed titles; `fraction`, the poster's bar, only where a
 * poster shows one. */
export const playbackPositions = Effect.fnUntraced(function* (film?: string) {
  yield* signedIn
  const person = yield* reader
  // Saves are prepended. A newer zero must hide an older pause too.
  const latest = new Map<string, Position>()
  for (const point of person.playbackPositions ?? []) {
    if (!latest.has(point.film)) latest.set(point.film, point)
  }
  const points = [...latest.values()].filter(
    (p) => p.position > 0 && !p.completed && (!film || film === p.film),
  )
  const allowed = new Set<string>()
  for (const slug of new Set(points.map((p) => p.household))) {
    const h = yield* readHouseholdFile(slug)
    if (h?.members.includes(person.slug)) allowed.add(slug)
  }
  const saved = points.filter((p) => allowed.has(p.household))
  const missing = saved.filter((p) => !p.duration).map((p) => p.film)
  const runtime = missing.length
    ? yield* (yield* Sqlite).read((db) => yearAndRuntime(db, missing))
    : undefined
  return Object.fromEntries(
    saved.map((p) => {
      const { lengthMs } = cardProgress(p, runtime?.get(p.film))
      const share = lengthMs ? p.position / lengthMs : 0
      const fraction = share > 0 && share < 1 ? share : undefined
      return [
        p.film,
        {
          household: p.household,
          position: p.position,
          ...(p.episode && { episode: p.episode }),
          // The poster's bar: only strictly between 0 and 1, and none once
          // she removed the title from Continuar assistindo (#2030).
          ...(fraction !== undefined && !p.dismissed && { fraction }),
          ...(p.dismissed && { dismissed: true }),
        },
      ]
    }),
  )
})

const recordEpisode = Effect.fnUntraced(function* (
  db: Connection,
  attendees: readonly string[],
  show: string,
  item: EpisodeJson | undefined,
  at: number | undefined,
  date?: string,
  rating: number | null = null,
) {
  if (!item) return null
  const showLabel = yield* targetLabel(db, show)
  date ??= yield* requestToday
  const episodeLabel = labelOfEpisode(item)
  const { episode } = item
  const line = { date, show, showLabel, episode, episodeLabel, rating }
  let added = false
  for (const person of attendees) {
    const out = yield* mergeImportedEpisodes(db, person, source, [
      { ...line, at },
    ])
    if (out.added) added = true
  }
  return added ? { ...line, source, undated: false } : null
})

export const tvWatchedEpisode = Effect.fnUntraced(function* (
  token: string,
  show: string,
  episode: string,
  attendees: readonly string[],
) {
  return yield* (yield* DataStore).transaction(
    { author: ENGINE_AUTHOR, message: 'record TV episode' },
    Effect.fnUntraced(function* (db: Connection) {
      const { members } = yield* paired(token)
      if (!includesAll(members, attendees)) return yield* invalid()
      const list = yield* orderedEpisodes(db, show)
      const now = (yield* currentEpisodes(db, [episode]))(episode)
      const item = list.find((e) => e.episode === now)
      if (!item) return yield* invalid()
      const at = yield* Clock.currentTimeMillis
      yield* recordEpisode(db, attendees, show, item, at)
      return { show, episode }
    }),
  )
})

export const tvEpisodes = Effect.fnUntraced(function* (
  token: string,
  person: string,
  show: string,
  season?: number,
  reveal?: string,
  attendees: readonly string[] = [person],
) {
  const { members } = yield* paired(token)
  if (attendees[0] !== person || !includesAll(members, attendees))
    return yield* invalid()
  return yield* season === undefined
    ? showEpisodes({ show, viewer: { attendees }, airDates: true })
    : seasonPreviews(show, season, { attendees, reveal })
})

const seasonFacts = Effect.fnUntraced(function* (show: string, season: number) {
  const rows = yield* (yield* Sqlite).read((db) =>
    db.all(
      `SELECT e.id, e.ano, e.duracao_min, i.nota_imdb FROM episodios e
       LEFT JOIN episodios_imdb i ON i.episodio_id = e.id
       WHERE e.serie_id = ? AND e.temporada = ?`,
      show,
      season,
    ),
  )
  return new Map(
    rows.map((row) => [
      text(row, 'id'),
      {
        imdbRating: numOrNull(row, 'nota_imdb'),
        year: numOrNull(row, 'ano'),
        runtime: numOrNull(row, 'duracao_min'),
      },
    ]),
  )
})

const NO_FACTS = { year: null, imdbRating: null, runtime: null }

/** What TMDB says of the Episódio, but its day: `episodeAirDates` has that. One
 * hidden for spoilers says nothing. */
function toldOf(
  { number, hidden }: EpisodeJson,
  details: ReadonlyMap<number, EpisodeDetails> | undefined,
): Omit<EpisodeDetails, 'airDate'> {
  if (hidden || number === null) return {}
  const { airDate: _date, ...told } = details?.get(number) ?? {}
  return told
}

export const seasonPreviews = Effect.fnUntraced(function* (
  show: string,
  season: number,
  viewer?: EpisodeViewer,
) {
  // First the names, which the list then has.
  const { details, failure } = yield* seasonWithNames(show, season)
  // Asked for by its number: a season to come is found (#4950).
  const catalog = yield* showEpisodes({ show, viewer, whole: true })
  const episodes = catalog.episodes.filter((item) => item.season === season)
  const facts = yield* seasonFacts(show, season)
  const dated = yield* episodeAirDates(show, [season])
  const preview = (item: EpisodeJson) => {
    const told = toldOf(item, details)
    const { year, ...known } = facts.get(item.episode) ?? NO_FACTS
    return {
      ...told,
      ...dated(item),
      ...known,
      year: year ?? told.year ?? null,
    }
  }
  return {
    ...catalog,
    /** Something of it did not come, and may at another try. */
    ...(failure && { sourceFailed: true }),
    episodes: episodes.map(preview),
  }
})

/** Of the titles `ids`, the ones the TV may show `person` (#2153): she is
 * a member of its Casa, unlocked, and the youngest viewer sets the
 * Classificação limit. Fails for anyone outside the unlocked group. */
export const tvTitles = Effect.fnUntraced(function* (
  token: string,
  person: string,
  ids: readonly string[],
  attendees: readonly string[] = [person],
) {
  const { members } = yield* paired(token)
  if (!attendees.includes(person) || !includesAll(members, attendees))
    return yield* invalid()
  const kept = yield* forChildren(
    attendees,
    ids.map((id) => ({ id })),
  )
  return kept.map((title) => title.id)
})

export const setProfilePin = Effect.fnUntraced(function* (
  person: string,
  pin: string | null,
) {
  yield* ownSignIn
  const access = yield* AccountAccess
  if (!access?.people.has(person) || (pin !== null && !/^\d{4}$/.test(pin)))
    return yield* invalidPin()
  yield* yield* profileApproval
  const salt = newSalt()
  const verifier =
    pin === null ? null : (yield* derive(pin, salt)).toString('hex')
  const saved = yield* writeAccounts((db) => {
    const sql = 'SELECT 1 FROM person_access WHERE account = ? AND person = ?'
    const holder = accountByPerson(db, person)
    if (holder && holder.id !== access.account) return false
    if (!db.prepare(sql).get(access.account, person)) return false
    if (verifier === null)
      db.prepare('DELETE FROM profile_pins WHERE person = ?').run(person)
    else {
      const save = db.prepare(
        'INSERT OR REPLACE INTO profile_pins VALUES (?, ?, ?)',
      )
      save.run(person, salt, verifier)
    }
    return true
  })
  if (!saved) return yield* invalidPin()
  return { protected: pin !== null }
})

const pinKey = crypto.randomBytes(32)
const mac = (key: string | Buffer, data: string) =>
  crypto.createHmac('sha256', key).update(data).digest('base64url')
const localKey = (id: string, salt: string) => `local.${id}.${mac(salt, id)}`
const proof = (binding: string, salt: string, expires: string) =>
  mac(pinKey, JSON.stringify([binding, salt, expires]))

/** Of `members`, who has a PIN and who is still locked to `binding` with
 * those `proofs`. */
export const lockedProfiles = Effect.fnUntraced(function* (
  members: readonly Person[],
  binding: string,
  proofs: string[],
) {
  const now = yield* Clock.currentTimeMillis
  return yield* readAccounts((db) => {
    const locked = new Map<string, string>()
    const pins = new Set<string>()
    for (const { slug } of members) {
      const salt = pinSalt(db, slug)
      if (salt === null) continue
      pins.add(slug)
      const unlocked = proofs.some((value) => {
        const expires = value.slice(0, 13)
        return (
          +expires > now && value.slice(13) === proof(binding, salt, expires)
        )
      })
      if (!unlocked) locked.set(slug, salt)
    }
    return { locked, pins }
  })
})

export const unlockProfile = Effect.fnUntraced(function* (
  access: string | HouseholdAccess,
  person: string,
  pin: string,
) {
  if (!/^\d{4}$/.test(pin)) return yield* invalidPin()
  const device =
    typeof access === 'string' &&
    /^local\.([a-f0-9]{16})\.[\w-]{43}$/.exec(access)?.[1]
  if (!device) {
    const members =
      typeof access === 'string'
        ? (yield* paired(access)).all
        : yield* currentMembers(yield* sharedHousehold(access))
    if (!includesAll(members, [person])) return yield* invalidPin()
  }
  const salt = yield* checkPin(
    person,
    pin,
    (salt) => !device || access === localKey(device, salt),
  )
  if (device) return { unlock: '' }
  const expires = String((yield* Clock.currentTimeMillis) + PIN_PROOF_MS)
  const binding =
    typeof access === 'string'
      ? access.split('.').slice(0, 2).join('.')
      : access.session
  return { unlock: expires + proof(binding, salt, expires) }
})

type CastEntry = Named & { film: string; item?: EpisodeJson }
export const castTitles = Effect.fnUntraced(function* (
  household: string,
  attendees: readonly string[],
  token: GroupAccess | null,
  available: (credential: Credential) => Map<string, Set<string>>,
  session?: string,
) {
  const access = yield* playbackCredential(household, attendees, token, session)
  const titles = available(access)
  const ids = [...titles.keys()]
  return yield* (yield* Sqlite).read((db) =>
    Effect.gen(function* () {
      const rows = yield* db.all(
        `SELECT id,kind,${titlesSql('f', 'title')} FROM filmes f
         WHERE id IN (SELECT value FROM json_each(?)) ORDER BY title,id`,
        JSON.stringify(ids),
      )
      const read = yield* markedCatalog(db, ids, attendees)
      const visible = yield* episodeVisibility(db, ids, { attendees })
      return rows.flatMap<CastEntry>((row) => {
        const film = text(row, 'id')
        const named = { title: text(row, 'title'), ...secondOf(row, 'title') }
        const codes = titles.get(film)!
        if (text(row, 'kind') === 'film')
          return codes.has('') ? [{ film, ...named }] : []
        return unambiguousEpisodes(read(film)).flatMap((item) =>
          item.code && codes.has(item.code)
            ? [{ film, ...named, item: visible(item) }]
            : [],
        )
      })
    }),
  )
})

interface PlaybackEvent extends TvViewer {
  manual?: boolean
  expectedRating?: number
  membership?: string
  target?: EpisodeTarget
  id: string
  film: string
  day: string
  at?: number
  completed?: boolean
  position: number
}

const manualConflict = Effect.fnUntraced(function* (
  { same }: OtherReleases,
  viewer: Person,
  event: PlaybackEvent,
) {
  if (!event.manual || event.rating === undefined) return
  const current = (yield* items(viewer, 'seen')).find(
    (s) =>
      same(s.target, event.film) &&
      s.watched === event.day &&
      s.source === source,
  )?.rating
  const score = current == null ? 0 : current * 2
  if (score !== event.rating && score !== (event.expectedRating ?? 0))
    return score
})

/** The event with the id its Episódio has now (#4083). */
const eventNow = (sent: PlaybackEvent, episode: string | undefined) =>
  episode !== undefined && sent.target
    ? { ...sent, target: { ...sent.target, episode } }
    : sent

export const tvSync = Effect.fnUntraced(function* (
  token: string,
  sent: PlaybackEvent,
) {
  const { id, person, film, completed, day } = sent
  const revision = sent.membership ?? ''
  if (!validDay(day, yield* requestToday) || !validEvent(sent))
    return yield* invalid()
  return yield* (yield* DataStore).transaction(
    { author: ENGINE_AUTHOR, message: 'sync playback' },
    Effect.fnUntraced(function* (db: Connection) {
      const { h, members } = yield* playbackGroup(token, [person], undefined)
      if (revision !== membershipOf(h, person)) return yield* invalid()
      const viewer = members.find((p) => p.slug === person)!
      const events = viewer.playbackEvents ?? []
      if (events.includes(id)) return { saved: true }
      const conflict = yield* manualConflict(db.releases(), viewer, sent)
      if (conflict !== undefined) return { saved: false, conflict }
      const item = yield* positionTarget(db, film, sent.target)
      const event = eventNow(sent, item?.episode)
      const at = viewingTime(event, yield* Clock.currentTimeMillis)
      const next = reconcile(viewer, event, h.slug, at)
      const playbackEvents = [...events, id]
      // Recording a viewing from the title page is a mark, not a play.
      if (item && !event.manual)
        yield* endByPlaying(db, person, {
          film,
          episode: item.episode,
          position: event.position,
          completed,
          at,
        })
      const { rating, playbackRatings } = rate(viewer, event, at)
      const active = resumeAfterSync(db, viewer, next, event, at)
      const updated = { ...active, playbackRatings, playbackEvents }
      let history
      if (completed) {
        if (item)
          yield* recordEpisode(db, [person], film, item, at, day, rating)
        else {
          const label = yield* targetLabel(db, film)
          history = yield* viewing(
            db.releases(),
            updated,
            film,
            label,
            day,
            rating,
          )
        }
      }
      if (history) yield* savePersonAndSync(db, history)
      else yield* savePerson(updated)
      return { saved: true }
    }),
  )
})

/** A late checkpoint can update an older episode without bringing the show back to Home. */
function resumeAfterSync(
  db: Connection,
  viewer: Person,
  next: Person,
  event: PlaybackEvent,
  at: number | undefined,
) {
  const work = db.releases().shown(event.film)
  const hiddenAt = viewer.hiddenProgress?.get(work)
  if (hiddenAt === undefined || at === undefined || at <= hiddenAt) return next
  const fresh = event.manual
    ? event.completed
    : next !== viewer && positionOf(next, event.film)?.at === at
  return fresh ? restoreProgress(next, work) : next
}

function acceptedRating(event: PlaybackEvent, stale: boolean) {
  return stale && !event.manual ? undefined : event.rating
}
function rate(p: Person, event: PlaybackEvent, at?: number) {
  const playbackRatings = new Map(p.playbackRatings)
  const key = event.target?.episode ?? event.film + ':' + event.day
  const last = playbackRatings.get(key)
  const stale = last !== undefined && (at ?? -Infinity) <= last
  const rating = acceptedRating(event, stale)
  if (rating !== undefined && at !== undefined)
    playbackRatings.set(key, last === undefined ? at : Math.max(at, last))
  return { rating, playbackRatings }
}

function reconcile(p: Person, event: PlaybackEvent, h: string, at?: number) {
  // Recording a viewing from the title page is not a player checkpoint.
  if (event.manual) return p
  const { film, position, completed, target } = event
  const previous = positionOf(p, film)
  if (at === undefined) return p
  if (previous && (previous.at ?? Infinity) >= at)
    return withOlderEpisode(p, previous, event, h, at)
  const revision = (previous?.revision ?? 0) + 1
  const point = { film, position, at, revision, household: h, completed }
  return withEpisode(p, { ...point, episode: target?.episode })
}

/** An Episode she played before the last one, told only now: its own place changes, and what she plays does not. */
function withOlderEpisode(
  p: Person,
  previous: Point,
  { position, target }: PlaybackEvent,
  household: string,
  at: number,
) {
  const episode = target?.episode
  if (!episode || episode === previous.episode || previous.dismissed) return p
  const place = { episode, household, position, at }
  return withPoint(p, { ...previous, places: placed(previous.places, place) })
}

/** The places with this one, unless they have a newer of its Episode. */
function placed(
  places: readonly EpisodePlace[] = [],
  place: EpisodePlace & { at: number },
) {
  const kept = places.find((p) => p.episode === place.episode)
  if (kept && (kept.at ?? Infinity) >= place.at) return places
  return bounded([place, ...places.filter((p) => p !== kept)])
}

function validEvent(event: PlaybackEvent) {
  const { id, position, completed, rating } = event
  return (
    /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id) &&
    validPosition(position, completed) &&
    (rating === undefined || (completed && validRating(event)))
  )
}

// A local calendar day can span UTC+14 through UTC-12.
function viewingTime({ day, at }: PlaybackEvent, now: number) {
  if (at === undefined || !Number.isSafeInteger(at) || at > now) return
  const hours = (at - Date.parse(day)) / 3600000
  return hours >= -14 && hours < 36 ? at : undefined
}
