// The Sessões on Início (#2944, map #2937, D7 and D8), one view model for the
// site, the phone and the TV: tonight's, on the top of the page, and the last
// one, a card at its end, with the words both clients say.

import { relativeDay } from './relative-day.ts'

export const homeTimeZone = () =>
  Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Sao_Paulo'

export const shelfRequest = (
  person: string,
  attendees?: readonly string[],
) => ({
  person,
  ...(attendees && { attendees }),
  timeZone: homeTimeZone(),
})

/** Who was there, with what she gave the film once told, 1 to 10. */
export type HomeAttendee = {
  person: string
  name: string
  rating?: number
  level?: 'liked' | 'neutral' | 'disliked'
}

export type HomeSession = {
  id: string
  /** `YYYY-MM-DD`. */
  date: string
  people: HomeAttendee[]
  /** What they saw, else the film of Hoje é este. */
  film?: {
    /** Null for a film the Catálogo does not have. */
    title: string | null
    poster: string | null
  }
  state: 'open' | 'to-tell' | 'told'
  /** The Casa asks for two or more (ADR 0014): it cannot redo this one. */
  single?: true
}

export type HomeSessions = {
  /** Null when the engine cannot say. */
  today: string | null
  /** The open one of today she is in. */
  tonight: {
    id: string
    date: string
    people: string[]
    /** The first titles of its list. */
    films: string[]
    /** Their posters, in the same order (#2990). */
    posters?: (string | null)[]
  } | null
  /** The latest of the others. */
  last: HomeSession | null
  /** How many more wait to be told, besides `last`. */
  waiting: number
}

/** The server's answer, or the error of one that is not it. */
export function shownSessions(value: unknown) {
  const sessions = value as HomeSessions | null
  if (!sessions || !('last' in sessions) || !('tonight' in sessions))
    throw new Error('Invalid home sessions response')
  return sessions
}

/** Every time zone turns its day on one of these. */
const QUARTER_MS = 15 * 60_000

let lastDay: { quarter: number; day: string } | undefined

/** The day it is for the Sessões, as `YYYY-MM-DD`: the engine's, which turns at
 * midnight in São Paulo wherever she is (`Today`). Written out once each quarter
 * of an hour: Início asks for it several times as it opens, and writing it is
 * slow on the Fire Stick (#4874). */
export function sessionsDay(now: Date) {
  const quarter = Math.floor(now.getTime() / QUARTER_MS)
  if (lastDay?.quarter !== quarter)
    lastDay = {
      quarter,
      day: now.toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' }),
    }
  return lastDay.day
}

/** What a kept answer still says on `today`: the Sessão of another day is not
 * tonight's (#3416). */
export function sessionsOn(sessions: HomeSessions, today: string) {
  const tonight = sessions.tonight?.date === today ? sessions.tonight : null
  if (sessions.today === today && sessions.tonight === tonight) return sessions
  return { ...sessions, today, tonight }
}

const LEVELS = {
  liked: 'gostou',
  neutral: 'neutro',
  disliked: 'não gostou',
} as const

export const LAST_SESSION = {
  title: 'Última Sessão',
  people: 'Quem estava',
  see: 'Ver',
  again: 'Refazer',
  asking: 'Refazendo…',
  failed: 'Não deu para refazer. Tente de novo.',
  tell: 'Contar como foi',
  /** What they saw, or what is left to say of it. */
  headline({ film, state }: HomeSession) {
    if (film) {
      const title = film.title ?? 'Um título fora do Catálogo'
      return state === 'to-tell' ? `Como foi ${title}?` : title
    }
    if (state === 'told') return 'Não viram nada'
    return state === 'to-tell' ? 'Viram alguma coisa?' : 'Ainda sem escolha'
  },
  when: ({ date }: Pick<HomeSession, 'date'>, today: string | null) =>
    relativeDay(date, today),
  /** What she said with no Nota. */
  level: ({ level }: HomeAttendee) => level && LEVELS[level],
  /** The names of the buttons, which say which Sessão. */
  label: (action: string, session: HomeSession, today: string | null) =>
    `${action}: Sessão de ${relativeDay(session.date, today).toLowerCase()}`,
  /** The others still to tell, and the way to them; none, no words. */
  waiting({ last, waiting }: HomeSessions) {
    if (waiting === 0) return null
    const more = last?.state === 'to-tell' ? 'Mais ' : ''
    return `${more}${waiting} ${waiting === 1 ? 'Sessão' : 'Sessões'} para contar`
  },
}
