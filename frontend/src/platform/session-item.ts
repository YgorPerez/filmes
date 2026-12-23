// A Sessão and its Presentes as the site's pages and the app's Início list them. Server only, but for the types.

import type { SessionSummary } from '@filmes/engine'
import { attendeeSlugs } from './session-selection'

// A Session's fields as the engine gives them (`openSessions`, `listSessions`, `readSession`: YAML read back as
// `unknown`), typed for the screens that show a Session (Sessões, Feedback, the Link da Sessão).

/** A film of a Session's current Recomendação. */
export type SessionFilm = { position: number; id: string; title: string }

type Item = {
  position?: unknown
  id?: unknown
  title?: unknown
  title_pt?: unknown
}

/** The Recomendação's films, by the title the Cartaz shows: `title`,
 * Brazilian first since #470; a Session from before it kept the
 * Portuguese one in `title_pt` (#272). A film with no title shows its id. */
export const sessionFilms = (recommendation: unknown): SessionFilm[] =>
  (Array.isArray(recommendation) ? (recommendation as Item[]) : []).map(
    (item) => ({
      position: Number(item.position),
      id: String(item.id),
      title:
        typeof item.title_pt === 'string'
          ? item.title_pt
          : typeof item.title === 'string'
            ? item.title
            : String(item.id),
    }),
  )

/** A Pessoa as the Sessions screens name her. `owner`: she is the Dono
 * looking (the logged-in Pessoa), or, with no one logged in, any Dono. */
export type SessionPerson = {
  person: string
  name: string
  owner: boolean
  /** In the new Session form's options only: she has fewer Notas than the
   * ruler's minimum and the Dono who looks may rate for her (herself, or a
   * Pessoa who is no Dono), so the form links her to the rating mode
   * (#571). */
  ratingMode?: true
  /** She is a child (#1116): her age today, which turns the child
   * Restrição on when she is a Presente ("por causa de"). */
  childAge?: number
  /** With `childAge`: the year she was born, which says why the age is
   * what it is ("nasceu em 2017", #1212). */
  childBirthYear?: number
}

/** A Session, as the list and its page show it. */
export type SessionItem = {
  posters?: {
    id: string
    title: string
    src: string | null
    fraction: number
  }[]
  id: string
  date: string
  request: string | null
  attendees: SessionPerson[]
  recommendation: SessionFilm[]
  open: boolean
  /** What the Feedback chose: the film, or null ("não vimos nada", or
   * still open); its title is null when the Catálogo does not have it
   * (#1034). */
  chosen: { id: string; title: string | null } | null
  /** The film of Hoje é este (#398); absent without one. */
  tonight?: { id: string; title: string | null }
  moods: string[]
  /** The Restrições' labels ("até 2h", "com criança de 7 anos"). */
  constraints: string[]
  /** The current version: 2 after one redo (#272). */
  version: number
  /** Open and its current version from before today: "para contar" from
   * the day after (#936). */
  toTell: boolean
  /** What the Dono added from the Cartaz, in order. */
  additions: string[]
  /** The Casa it started from (#489): its name to a Dono in it, `deleted`
   * once it is gone; null or absent without one, or one she does not
   * see. */
  household?: { name: string | null; deleted: boolean } | null
  /** Told only by Como foi (#1074): the page offers Contar, not Corrigir
   * (#1076). */
  partial?: true
  /** The slug of the Dono who opened it; absent when the file does not
   * say (#1223). */
  opener?: string
}

/** A Sessão as the pages list it, its Presentes named by `people`. */
export function sessionItem(
  s: SessionSummary,
  people: ReadonlyMap<string, SessionPerson>,
): SessionItem {
  const recommendation = sessionFilms(s.recommendation)
  return {
    id: s.id,
    date: s.date,
    request: typeof s.request === 'string' ? s.request : null,
    attendees: attendeeSlugs(s.attendees).map(
      (person) => people.get(person) ?? { person, name: person, owner: false },
    ),
    recommendation,
    open: s.open,
    chosen: s.chosen === null ? null : { id: s.chosen, title: s.chosenTitle },
    ...(s.tonight !== null && {
      tonight: { id: s.tonight, title: s.tonightTitle },
    }),
    moods: [...s.moods],
    constraints: [...s.constraints],
    version: s.version,
    toTell: s.toTell,
    additions: [...s.additions],
    household:
      s.household === null ||
      (s.household.name === null && !s.household.deleted)
        ? null
        : { name: s.household.name, deleted: s.household.deleted },
    ...(s.partial && { partial: true as const }),
    ...(s.owner !== null && { opener: s.owner }),
  }
}
