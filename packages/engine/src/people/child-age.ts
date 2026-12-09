// Idade da criança [child age] (#1116, map #1070): a Pessoa who is a child
// keeps the year she was born (`birth_year:` in her file), set on her page
// by who cares for her, and the `child` Restrição turns on by itself
// whenever she is a Presente (`sessions/present-child.ts`).
//
// The year, not the age: an age typed today is wrong next year, and a
// birth date is more than the Restrição needs. Her age is the one she has
// surely turned by today (this year minus the year she was born, minus
// one): before her birthday she is that age, after it a year more, and
// the Restrição never opens a rating before the day she reaches it. From
// 18 on she is no child: the Restrição's oldest age is 17. A Dono is no
// child, so a Dono's file never has the year.

import { Effect } from 'effect'
import { requestToday, type Run } from '../runtime/Run.ts'
import { engineError } from '../runtime/EngineError.ts'
import { CHILD_AGE_MAX, childAgeOn, type Person } from './Person.ts'
import {
  savePersonAndSync,
  writePerson,
  type PersonServices,
  type PersonWriteError,
  type WrittenBy,
} from './actions.ts'
import { readPeople, readPersonBySlug, resolvePerson } from './people.ts'

const yearOf = (today: string) => Number(today.slice(0, 4))

/** Her age today, as `childAgeOn`. */
const childAgeOf = (person: Person): Effect.Effect<number | null, never, Run> =>
  Effect.map(requestToday, (today) => childAgeOn(person.birthYear, today))

/** The youngest child among `slugs` (the Presentes), with her name; null
 * with none. On a tie, the first. */
export const youngestChild = (slugs: ReadonlyArray<string>) =>
  Effect.gen(function* () {
    let youngest: { readonly age: number; readonly name: string } | null = null
    for (const slug of slugs) {
      const person = yield* readPersonBySlug(slug)
      if (person.owner) continue
      const age = yield* childAgeOf(person)
      if (age !== null && (youngest === null || age < youngest.age))
        youngest = { age, name: person.name }
    }
    return youngest
  })

export interface ChildBirthYearSetInput extends WrittenBy {
  /** Slug, name or alias. */
  readonly person: string
  /** The year she was born; null takes it out. */
  readonly birthYear: number | null
}

export interface ChildBirthYearResult {
  readonly person: string
  readonly birthYear: number | null
  /** Her age today, as the Restrição reads it; null with no year. */
  readonly age: number | null
  /** The file changed. */
  readonly new: boolean
}

/** Sets the year a child was born, or takes it out: anyone who sees her
 * (#516), as her Ajustes; never on a Dono. The year gives an age of 0 to
 * 17 today. */
export const childBirthYearSet = (
  input: ChildBirthYearSetInput,
): Effect.Effect<
  ChildBirthYearResult,
  PersonWriteError,
  PersonServices | Run
> =>
  Effect.gen(function* () {
    const person = yield* resolvePerson(input.person)
    const today = yield* requestToday
    const year = input.birthYear
    if (year !== null) {
      if (person.owner)
        return yield* engineError(
          'invalid_usage',
          `${person.name} é Dono: a idade é só de criança`,
          'owner_child',
        )
      const thisYear = yearOf(today)
      if (
        !Number.isInteger(year) ||
        year > thisYear ||
        year < thisYear - CHILD_AGE_MAX - 1
      )
        return yield* engineError(
          'invalid_usage',
          `ano de nascimento de ${thisYear - CHILD_AGE_MAX - 1} a ${thisYear}`,
          'birth_year',
        )
    }
    const result = {
      person: person.slug,
      birthYear: year,
      age: childAgeOn(year ?? undefined, today),
    }
    if ((person.birthYear ?? null) === year) return { ...result, new: false }
    const { birthYear: _before, ...rest } = person
    yield* writePerson(
      input,
      `pessoa nascimento ${person.slug}: ${year ?? 'sem'}`,
      (db) =>
        savePersonAndSync(
          db,
          year === null ? rest : { ...rest, birthYear: year },
        ),
    )
    return { ...result, new: true }
  })

/** Each Pessoa who is a child today, by slug, with her age: what the Nova
 * Sessão and Editar o pedido forms say "por causa de" by (#1116). */
export const childAges = Effect.gen(function* () {
  const ages: Record<string, number> = {}
  for (const person of yield* readPeople) {
    if (person.owner) continue
    const age = yield* childAgeOf(person)
    if (age !== null) ages[person.slug] = age
  }
  return ages as Readonly<Record<string, number>>
})

/** Each Pessoa who is a child today, by slug, with the year she was born:
 * what the forms say her age by ("nasceu em 2017", #1212). */
export const childBirthYears = Effect.gen(function* () {
  const years: Record<string, number> = {}
  for (const person of yield* readPeople) {
    if (person.owner || person.birthYear === undefined) continue
    if ((yield* childAgeOf(person)) !== null)
      years[person.slug] = person.birthYear
  }
  return years as Readonly<Record<string, number>>
})
