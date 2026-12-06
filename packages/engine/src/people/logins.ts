// Who may log in (#464): the Pessoa with an e-mail, and whether she is Dono,
// read through the `DataStore` like every other Pessoa, so the app never
// reads filmes-dados itself. The files are read on every call: a Pessoa who
// stops being Dono, or whose e-mail changes, is out on her next request
// (ADR 0007), and one just created is in at once.
//
// A file the engine cannot read (no name, an unknown key, a broken
// frontmatter) lets no one in, and the others still count. An e-mail two
// Pessoas share lets neither in.

import { Effect } from 'effect'
import { DataStore } from '../data/DataStore.ts'
import type { EngineError } from '../runtime/EngineError.ts'
import type { Person } from './Person.ts'
import { PEOPLE_FOLDER, readPerson } from './people.ts'

/** A Pessoa found by her e-mail. Server only: the e-mail never goes to the
 * browser. */
export interface PersonLogin {
  /** Her slug, the file name without `.md`. */
  readonly person: string
  readonly name: string
  /** In lower case, as the login compares it. */
  readonly email: string
  readonly admin: boolean
}

/** An e-mail as the login compares it. */
export const normalizeEmail = (email: string): string =>
  email.trim().toLowerCase()

/** The Pessoa in the file, or null when the engine refuses it. */
const readable = (path: string) =>
  readPerson(path).pipe(Effect.orElseSucceed(() => null))

/** The e-mail of a Pessoa, when it is an address. */
const emailOf = (person: Person): string | null =>
  person.email !== null && person.email.includes('@')
    ? normalizeEmail(person.email)
    : null

/** Every readable Pessoa with an e-mail; none without filmes-dados. */
const withEmail: Effect.Effect<
  ReadonlyArray<{ person: Person; email: string }>,
  EngineError,
  DataStore
> = Effect.gen(function* () {
  const store = yield* DataStore
  const present = yield* store.ready.pipe(
    Effect.as(true),
    Effect.catchIf(
      (error) => error.code === 'missing_data',
      () => Effect.succeed(false),
    ),
  )
  if (!present) return []
  const prefix = `${PEOPLE_FOLDER}/`
  const files = (yield* store.list(PEOPLE_FOLDER)).filter(
    (path) => path.endsWith('.md') && !path.slice(prefix.length).includes('/'),
  )
  const people = yield* Effect.forEach(files, readable)
  return people.flatMap((person) => {
    const email = person === null ? null : emailOf(person)
    return person === null || email === null ? [] : [{ person, email }]
  })
})

const loginOf = ({
  person,
  email,
}: {
  person: Person
  email: string
}): PersonLogin => ({
  person: person.slug,
  name: person.name,
  email,
  admin: person.admin,
})

/** The one Pessoa among `people` with this e-mail, or null. */
const only = (
  people: ReadonlyArray<{ person: Person; email: string }>,
  email: string,
): PersonLogin | null => {
  const wanted = normalizeEmail(email)
  const found = people.filter((p) => p.email === wanted)
  return found.length === 1 && found[0] ? loginOf(found[0]) : null
}

/** The Pessoa whose e-mail is this one, Dono or not (the Trakt login,
 * #295), or null. */
export const personByEmail = (
  email: string,
): Effect.Effect<PersonLogin | null, EngineError, DataStore> =>
  Effect.map(withEmail, (people) => only(people, email))

/** The Dono whose e-mail is this one, or null: no Pessoa has it, the one
 * who has it is not Dono, or two Donos have it. */
export const ownerByEmail = (
  email: string,
): Effect.Effect<PersonLogin | null, EngineError, DataStore> =>
  Effect.map(withEmail, (people) =>
    only(
      people.filter((p) => p.person.owner),
      email,
    ),
  )

/** The Pessoa of this slug, only while her e-mail is hers alone (the
 * Trakt connection of a Pessoa, #269). */
export const personByLoginSlug = (
  slug: string,
): Effect.Effect<PersonLogin | null, EngineError, DataStore> =>
  Effect.gen(function* () {
    if (!/^[\w-]+$/.test(slug)) return null
    const people = yield* withEmail
    const mine = people.find((p) => p.person.slug === slug)
    if (mine === undefined) return null
    const found = only(people, mine.email)
    return found?.person === slug ? found : null
  })
