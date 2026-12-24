// The Sessões list (#2981, map #2937 D30), one view model for the site, the
// phone and the TV: each row leads with the poster of the film they saw, who
// was there and their stars; one not told yet, with its films' posters.

import { partsOf, shortDate } from './dates.ts'
import { relativeDay } from './relative-day.ts'
import type { HomeAttendee } from './home-sessions.ts'
import { joinNames } from './session-view.ts'
import type { TellFilm } from './tell.ts'

/** A poster of a row, with how much of the film she who reads played. */
export type SessionPoster = TellFilm & { progress?: number }

export type SessionRow = {
  id: string
  /** `YYYY-MM-DD`. */
  date: string
  /** The day in words, from the server's today. */
  when: string
  people: HomeAttendee[]
  /** What they saw, or the film of Hoje é este; with neither, the first of
   * its list. Empty when they saw nothing. */
  films: SessionPoster[]
  /** How many more films its list has. */
  more?: number
  /** `films` is the one film of the night, which the row names. */
  chosen?: true
  state: 'open' | 'to-tell' | 'told'
  /** Its Casa by name, where the list has more than one Casa's. */
  household?: string
}

const DAY_MS = 86_400_000

/** A row's day: "Hoje", "Ontem", the weekday within the week, then the date,
 * with its year when it is not this one. */
export function sessionWhen(date: string, today: string | null) {
  const ago =
    today === null ? NaN : (Date.parse(today) - Date.parse(date)) / DAY_MS
  return ago >= 0 && ago < 7
    ? relativeDay(date, today)
    : shortDate(date, (today && partsOf(today)?.year) || undefined)
}

/** The ones not told first, then the told ones, each the latest first. Two
 * of one day keep the order they came in. */
export const openFirst = (rows: readonly SessionRow[]) =>
  [...rows].sort(
    (a, b) =>
      Number(a.state === 'told') - Number(b.state === 'told') ||
      b.date.localeCompare(a.date),
  )

/** The ones the notice counts, and its page lists. */
export const toTell = (rows: readonly SessionRow[]) =>
  rows.filter((row) => row.state === 'to-tell')

const names = (people: readonly HomeAttendee[]) =>
  joinNames(people.map((p) => p.name))

export const SESSION_LIST = {
  title: 'Sessões',
  toTell: 'Para contar',
  /** The notice over the list; with none to tell, no words. */
  notice: (count: number) =>
    count === 0
      ? null
      : `${count} ${count === 1 ? 'Sessão' : 'Sessões'} para contar`,
  empty: 'Nenhuma Sessão ainda.',
  allTold: 'Nenhuma Sessão para contar.',
  names,
  /** The film of the night, or who was there while there is none. */
  headline: ({ films: [film], chosen, state, people }: SessionRow) =>
    chosen && film
      ? film.title
      : state === 'told'
        ? 'Não viram nada'
        : names(people),
  /** The day, the Casa, and what is left of one not told; not on the page
   * of the ones to tell, whose title says it. */
  caption: ({ when, household, state }: SessionRow, telling = false) =>
    [
      when,
      household,
      state === 'open' && 'Aberta',
      // The two words never part over a line.
      state === 'to-tell' && !telling && 'Para\u00a0contar',
    ]
      .filter(Boolean)
      .join(' · '),
  /** Whether the row lists who was there under its headline. */
  listsPeople: ({ chosen, state }: SessionRow) => chosen || state === 'told',
  more: (count: number) => `e mais ${count} na lista`,
  /** The site's; a device asks for the connection instead. */
  unavailable: 'Não deu para abrir as Sessões. O erro ficou registrado.',
  outside: 'Um título fora do Catálogo',
  householdDeleted: 'Casa excluída',
}
