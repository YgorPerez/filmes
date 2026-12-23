// The rows of the Sessões list (#2981, `SessionRow` of `packages/finder/session-list.ts`), for the site's `/sessoes`,
// a phone signed in with a Conta and a device of the Casa. The whole page asks once for its posters, once for what each
// Presente gave and once for today. Server only.

import { requestToday, toldReactions, type Engine } from '@filmes/engine'
import {
  SESSION_LIST,
  sessionWhen,
  type SessionRow,
} from '@filmes/finder/session-list'
import type { TellFilm } from '@filmes/finder/tell'
import { valueOf } from './engine-log'
import { peopleOf, stateOf } from './home-sessions'
import { playbackFractions } from './playback-fractions'
import type { SessionItem } from './session-item'
import { tellFilms } from './session-tell'

/** How many posters lead a Sessão with no film of its own yet. */
const SHOWN = 3

/** The film of the night: what they saw, or Hoje é este. */
const nightOf = (s: SessionItem) => s.chosen ?? s.tonight

type Shown = { id: string; title: string | null }

/** The films a row shows, before their posters. */
const shownOf = (s: SessionItem): Shown[] => {
  const night = nightOf(s)
  if (night) return [night]
  return s.open ? s.recommendation.slice(0, SHOWN) : []
}

const householdOf = ({ household }: SessionItem) =>
  household &&
  (household.name ?? (household.deleted && SESSION_LIST.householdDeleted))

/** The rows of `sessions`, in their order. With `self`, a Conta: she is
 * "Você", each row says its Casa and each poster how much she played. A
 * device of the Casa names everyone, and every row is of that Casa. */
export async function sessionRows(
  engine: Engine,
  sessions: readonly SessionItem[],
  self?: string,
): Promise<SessionRow[]> {
  const ids = [...new Set(sessions.flatMap(shownOf).map((film) => film.id))]
  const [films, told, today, played] = await Promise.all([
    tellFilms(engine, ids),
    engine.run(
      toldReactions(sessions.filter((s) => s.chosen).map((s) => s.id)),
      self === undefined ? {} : { owner: self },
    ),
    engine.run(requestToday),
    self === undefined ? {} : playbackFractions(engine, self, ids),
  ])
  const reactions = valueOf(told) ?? {}
  const progress: Readonly<Record<string, number>> = played
  const day = valueOf(today)
  const posterOf = ({ id, title }: Shown) => {
    const film: TellFilm = films[id] ?? {
      id,
      title: title ?? SESSION_LIST.outside,
    }
    return id in progress ? { ...film, progress: progress[id] } : film
  }
  return sessions.map((s): SessionRow => {
    const shown = shownOf(s)
    const night = nightOf(s)
    const more = night ? 0 : s.open ? s.recommendation.length - shown.length : 0
    const household = self === undefined ? null : householdOf(s)
    return {
      id: s.id,
      date: s.date,
      when: sessionWhen(s.date, day),
      people: peopleOf(s, self, reactions[s.id]),
      films: shown.map(posterOf),
      ...(more > 0 && { more }),
      ...(night && { chosen: true }),
      state: stateOf(s),
      ...(household && { household }),
    }
  })
}
