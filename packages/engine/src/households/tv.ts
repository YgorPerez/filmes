import { createHash, randomBytes } from 'node:crypto'
import { Effect } from 'effect'
import { DataStore, ENGINE_AUTHOR } from '../data/DataStore.ts'
import { savePersonAndSync } from '../people/actions.ts'
import { DEFAULT_AUDIO_PROFILE } from '../people/audio-profile.ts'
import { personColors } from '../people/colors.ts'
import { targetLabel } from '../people/facts.ts'
import { addItem, items, replaceItem, type Person } from '../people/Person.ts'
import { readPeople } from '../people/people.ts'
import type { RecommendedFilm } from '../recommendation/ranking.ts'
import { shelves } from '../recommendation/shelves.ts'
import { engineError } from '../runtime/EngineError.ts'
import { Owner, requestToday } from '../runtime/Run.ts'
import { OpeningTv } from '../sessions/directory.ts'
import { readOpenSession, sessionAttendees } from '../sessions/file.ts'
import { recommendSession } from '../sessions/redo.ts'
import { confirmOpenTonight } from '../sessions/votes.ts'
import {
  readHouseholdFile,
  tvGrants,
  withTvGrants,
  writeHousehold,
} from './Household.ts'
import { change, requester, visible } from './households.ts'

export interface TvDevice {
  readonly id: string
  readonly pairedOn: string
}

const digest = (token: string) =>
  createHash('sha256').update(token).digest('hex')

const signedIn = Effect.gen(function* () {
  if ((yield* Owner) === null)
    return yield* engineError('invalid_usage', 'Entre para cuidar da TV.')
})

export const householdTvs = Effect.fnUntraced(function* (household: string) {
  yield* signedIn
  const h = yield* visible(household, yield* requester)
  return [...tvGrants(h)].map(([id, { pairedOn }]): TvDevice => ({
    id,
    pairedOn,
  }))
})

/** Only the pairing exchange gets the token. Neither the code nor the
 * polling credential is a device grant. */
export const pairTv = Effect.fnUntraced(function* (household: string) {
  yield* signedIn
  const today = yield* requestToday
  return yield* change(household, 'pair TV', (h) =>
    Effect.gen(function* () {
      const deviceToken = h.slug + '.' + randomBytes(32).toString('base64url')
      const id = randomBytes(8).toString('hex')
      const grants = tvGrants(h)
      grants.set(id, { hash: digest(deviceToken), pairedOn: today })
      yield* writeHousehold(withTvGrants(h, grants))
      return { deviceToken, id }
    }),
  )
})

export const revokeTv = Effect.fnUntraced(function* (
  household: string,
  id: string,
) {
  yield* signedIn
  yield* change(household, 'revoke TV', (h) => {
    const grants = tvGrants(h)
    grants.delete(id)
    return writeHousehold(withTvGrants(h, grants))
  })
})

const denied = () => engineError('not_found', 'TV desconectada.')
const invalid = () =>
  engineError('invalid_usage', 'Confira os perfis e o filme na TV.')

const paired = Effect.fnUntraced(function* (token: string) {
  const slug = token.split('.')[0]
  const h = slug && (yield* readHouseholdFile(slug))
  if (!h) return yield* denied()
  const hash = digest(token)
  const grant = [...tvGrants(h)].find(([, g]) => g.hash === hash)
  if (!grant) return yield* denied()
  const people = new Map((yield* readPeople).map((p) => [p.slug, p]))
  const members = h.members.flatMap((slug) => people.get(slug) ?? [])
  return { h, members, id: grant[0] }
})

const includesAll = (members: readonly Person[], people: readonly string[]) =>
  people.length > 0 &&
  new Set(people).size === people.length &&
  people.every((slug) => members.some((p) => p.slug === slug))

export const tvProfiles = Effect.fnUntraced(function* (token: string) {
  const { h, members } = yield* paired(token)
  const colors = personColors(h.members)
  return {
    household: h.slug,
    name: h.name,
    profiles: members.map(({ slug, name, audioProfile }) => ({
      person: slug,
      name,
      avatar: {
        initial: name.slice(0, 1).toUpperCase(),
        color: colors.get(slug),
      },
      // Her audio and subtitle choices (#1811); the TV picks the tracks.
      playbackProfile: audioProfile ?? DEFAULT_AUDIO_PROFILE,
    })),
  }
})

// Send film metadata only. Evidence, predicted ratings and file names
// belong to the app, never to the living-room screen.
const card = ({
  id,
  title,
  originalTitle,
  year,
  poster,
  synopsis,
  runtimeMinutes,
  genres,
  imdbRating,
}: RecommendedFilm) => ({
  id,
  title,
  originalTitle,
  year,
  poster,
  synopsis,
  runtimeMinutes,
  genres,
  imdbRating,
})

export const tvShelves = Effect.fnUntraced(function* (
  token: string,
  person: string,
) {
  const { members } = yield* paired(token)
  if (!includesAll(members, [person])) return yield* invalid()
  const result = yield* shelves({ person })
  return {
    person,
    shelves: result.shelves.map(({ slug, title, films }) => ({
      slug,
      title,
      films: films.map(card),
    })),
  }
})

export const tvSession = Effect.fnUntraced(function* (
  token: string,
  attendees: readonly string[],
) {
  const { h, members, id } = yield* paired(token)
  const dono =
    members.find((p) => p.owner && attendees.includes(p.slug)) ??
    members.find((p) => p.owner)
  if (!dono || attendees.length < 2 || !includesAll(members, attendees))
    return yield* invalid()
  const result = yield* recommendSession({ household: h.slug, attendees }).pipe(
    Effect.provideService(Owner, dono.slug),
    Effect.provideService(OpeningTv, id),
  )
  return { session: result.session.id, films: result.films.map(card) }
})

export const tvTonight = Effect.fnUntraced(function* (
  token: string,
  session: string,
  film: string,
) {
  const store = yield* DataStore
  return yield* store.transaction(
    { author: ENGINE_AUTHOR, message: 'confirm tonight on TV' },
    () =>
      Effect.gen(function* () {
        const { h, members, id } = yield* paired(token)
        const open = yield* readOpenSession(session, 'A Sessão já terminou.')
        if (
          open.front.get('household') !== h.slug ||
          open.front.get('tv_device') !== id ||
          !includesAll(members, sessionAttendees(open.front))
        )
          return yield* invalid()
        yield* confirmOpenTonight({ session, film }, open, 'tv')
        return { session, film }
      }),
  )
})

export interface TvViewer {
  readonly person: string
  readonly rating?: number
}

const source = 'Finder TV'

/** A later Nota edits today's same Assistida. A retry without the Nota
 * cannot erase it. */
const viewing = Effect.fnUntraced(function* (
  person: Person,
  film: string,
  label: string,
  today: string,
  rating: number | null,
) {
  const previous = (yield* items(person, 'seen')).find(
    (s) => s.target === film && s.watched === today && s.source === source,
  )
  if (previous)
    return rating === null || previous.rating === rating
      ? null
      : yield* replaceItem(person, 'seen', previous, { ...previous, rating })
  return (yield* addItem(person, 'seen', {
    date: today,
    watched: today,
    source,
    target: film,
    label,
    rating,
  })).person
})

export const tvWatched = Effect.fnUntraced(function* (
  token: string,
  film: string,
  viewers: readonly TvViewer[],
) {
  const store = yield* DataStore
  const today = yield* requestToday
  return yield* store.transaction(
    { author: ENGINE_AUTHOR, message: 'record TV viewing' },
    (db) =>
      Effect.gen(function* () {
        const { members } = yield* paired(token)
        if (
          !/^tt\d+$/.test(film) ||
          !includesAll(
            members,
            viewers.map((v) => v.person),
          ) ||
          viewers.some(
            ({ rating }) =>
              rating !== undefined &&
              (!Number.isInteger(rating) || rating < 1 || rating > 10),
          )
        )
          return yield* invalid()
        const label = yield* targetLabel(db, film)
        for (const { person, rating } of viewers) {
          const member = members.find((p) => p.slug === person)
          if (!member) return yield* invalid()
          const updated = yield* viewing(
            member,
            film,
            label,
            today,
            rating === undefined ? null : rating / 2,
          )
          if (updated) yield* savePersonAndSync(db, updated)
        }
        return { film, watched: today }
      }),
  )
})
