// A guest on the Link da Sessão becomes a Pessoa (#399, map #395). Someone
// whose name is not on the link taps "Não estou na lista" and gives her
// name: she becomes a Pessoa in filmes-dados, the Session keeps her slug in
// `guests:`, and the Session is redone with her among the Presentes, each
// film of the screen that still passes kept at its own number, as when a
// Dono edits the Presentes (#371).
//
//     guests: [marina]
//
// `guests:` is what lets her import her own Letterboxd or Trakt from the
// link or from Como foi, with no Dono's yes: only a guest of this Session,
// still among its Presentes, open or counted (Como foi asks her after the
// night, #1356). Every write is signed by the Session's Dono, as the
// link's other writes are. Nobody is logged in on the link, so no one else
// is ever added through it: a name that already finds a Pessoa is refused,
// unless she is this Session's guest (a second tap, or a redo that
// failed halfway).

import { Effect } from 'effect'
import type { Author } from '../data/DataStore.ts'
import { DataStore } from '../data/DataStore.ts'
import {
  isSequence,
  pyStrValue,
  pyTruthy,
  type YamlMapping,
  type YamlValue,
} from '../data/yaml.ts'
import { checkPeopleQuota } from '../data/limits.ts'
import { syncPerson } from '../people/facts.ts'
import { createPerson, readPeople } from '../people/people.ts'
import { keepFor } from '../people/visibility.ts'
import { casefold, pyStrip } from '../compat/text.ts'
import { engineError } from '../runtime/EngineError.ts'
import { sessionOwner } from './feedback.ts'
import { isOpen, readSession, sessionAttendees, writeSession } from './file.ts'
import { syncSession } from './database.ts'
import { authorFor } from './open.ts'
import { openSessionFront, redoWithAttendees } from './redo.ts'

/** The longest name the link takes. */
const MAX_NAME = 40

export interface JoinSessionRequest {
  /** The Session's id. */
  readonly session: string
  /** Her name, as she typed it. */
  readonly name: string
}

const slugsOf = (value: YamlValue | undefined): string[] =>
  value !== undefined && pyTruthy(value) && isSequence(value)
    ? value.map((v) => pyStrValue(v))
    : []

/** The Session's guests: the Pessoas who joined by its link. */
export const sessionGuests = (front: YamlMapping): ReadonlyArray<string> =>
  slugsOf(front.get('guests'))

/** The name as the Pessoa will have it; refused when empty or too long. */
const nameOf = (typed: string) => {
  const name = pyStrip(typed).replace(/\s+/gu, ' ')
  if (name === '')
    return Effect.fail(
      engineError('invalid_usage', 'diga o seu nome', 'name_required'),
    )
  if (name.length > MAX_NAME)
    return Effect.fail(
      engineError(
        'invalid_usage',
        `o nome tem mais de ${MAX_NAME} letras`,
        'name_too_long',
      ),
    )
  return Effect.succeed(name)
}

/** This Session's guest the name finds (slug, name or alias), if any. */
const guestNamed = (front: YamlMapping, name: string) =>
  Effect.map(readPeople, (people) => {
    const guests = new Set(sessionGuests(front))
    const wanted = casefold(name)
    return people.find(
      (p) =>
        guests.has(p.slug) &&
        [p.slug, p.name, ...p.aliases].some((n) => casefold(n) === wanted),
    )
  })

/** Creates the Pessoa and adds her to the Session's `guests:`, in one
 * commit by the Session's Dono. */
const createGuest = (session: string, name: string, author: Author) =>
  Effect.flatMap(DataStore, (writer) =>
    writer.transaction(
      { author, message: `guest ${name} joins session ${session}` },
      (db) =>
        Effect.gen(function* () {
          const { frontmatter, body } = yield* readSession(session)
          if (!isOpen(frontmatter))
            return yield* engineError(
              'closed_session',
              `a Sessão ${session} já tem Feedback`,
            )
          const person = yield* createPerson({ name })
          yield* syncPerson(db, person)
          const front = new Map(frontmatter)
          front.set('guests', [...sessionGuests(frontmatter), person.slug])
          yield* syncSession(db, session, front)
          yield* writeSession(session, front, body)
          return person.slug
        }),
    ),
  )

/** "Não estou na lista": she becomes a Pessoa and a Presente of the open
 * Session, which is redone with her. Returns her slug and the redo. */
export const joinSession = (request: JoinSessionRequest) =>
  Effect.gen(function* () {
    const { session } = request
    const name = yield* nameOf(request.name)
    const front = yield* openSessionFront(session)
    const author = yield* authorFor(yield* sessionOwner(session))
    const again = yield* guestNamed(front, name)
    let person = again?.slug
    if (person === undefined) {
      // The Session Dono's Conta keeps her (#516), within its quota (#527).
      const owner = front.get('owner')
      const keeper = typeof owner === 'string' ? owner : null
      yield* checkPeopleQuota(keeper)
      person = yield* createGuest(session, name, author)
      yield* keepFor(keeper, person)
    }
    const current = yield* openSessionFront(session)
    const attendees = sessionAttendees(current)
    if (attendees.includes(person)) return { person, redone: null }
    const redone = yield* redoWithAttendees(session, current, [
      ...attendees,
      person,
    ])
    return { person, redone }
  })

/** Refused unless `person` is a guest of Session `session`, open or
 * counted, and still among its Presentes: the reason is `not_guest`. A
 * deleted Session is `deleted_session`. */
const sessionGuest = (session: string, person: string) =>
  Effect.gen(function* () {
    const { frontmatter: front } = yield* readSession(session)
    if (
      !sessionGuests(front).includes(person) ||
      !sessionAttendees(front).includes(person)
    )
      return yield* engineError(
        'invalid_usage',
        `${person} não entrou pelo link da Sessão ${session}`,
        'not_guest',
      )
    return front
  })

export interface GuestRequest {
  readonly session: string
  /** Her slug. */
  readonly person: string
}

/** Who signs a guest's own import from the link or Como foi: the
 * Session's Dono. Only for a guest of the Session who is still a Presente;
 * after the night is counted too (#1356), since Como foi asks her then. */
export const guestImportAuthor = (request: GuestRequest) =>
  Effect.gen(function* () {
    yield* sessionGuest(request.session, request.person)
    return yield* authorFor(yield* sessionOwner(request.session))
  })

/** After a guest's import, the open Session is redone with her new taste:
 * the same Presentes, each film that still passes kept at its number. A
 * counted Session has no list to redo: null (#1356). */
export const redoForGuest = (request: GuestRequest) =>
  Effect.gen(function* () {
    const front = yield* sessionGuest(request.session, request.person)
    if (!isOpen(front)) return null
    return yield* redoWithAttendees(
      request.session,
      front,
      sessionAttendees(front),
    )
  })
