// The Sessões on Início (#2944): tonight's and the last one, as the site, the phone and the TV draw them
// (`HomeSessions`, `packages/finder/home-sessions.ts`). The site's landing builds them with the rest of the home; the
// app reads them alone, from `/api/pessoal/sessoes?como=inicio` as her Conta and from `/api/tv/sessoes` for the profile
// chosen on a device of the Casa. Server only.

import {
  filmCovers,
  requestToday,
  toldReactions,
  type Engine,
  type ToldReaction,
} from '@filmes/engine'
import type {
  HomeAttendee,
  HomeSession,
  HomeSessions,
} from '@filmes/finder/home-sessions'
import { valueOf } from './engine-log'
import type { SessionItem } from './session-item'

/** What the home asks the engine besides the Sessões: today, the covers and
 * what each one gave the film of a told Sessão. Null when it cannot say. */
export interface HomeShelf {
  today(): Promise<string | null>
  covers(films: readonly string[]): Promise<Record<string, string | null>>
  reactions(session: string): Promise<readonly ToldReaction[] | null>
}

export const homeShelf = (engine: Engine): HomeShelf => ({
  today: async () => valueOf(await engine.run(requestToday)),
  covers: async (films) =>
    valueOf(await engine.run(filmCovers({ films }))) ?? {},
  reactions: async (session) =>
    valueOf(await engine.run(toldReactions([session])))?.[session] ?? null,
})

/** How many of tonight's titles its card names. */
const TONIGHT_TITLES = 3

type Seen = {
  today: string | null
  /** Called "Você", and first: the Conta reading. A device of the Casa
   * names everyone. */
  self?: string
}

const isTonight = (s: SessionItem, person: string, today: string | null) =>
  s.open &&
  today !== null &&
  s.date === today &&
  s.attendees.some((a) => a.person === person)

/** Who was there, `self` first and as "Você", with what each gave. */
export function peopleOf(
  { attendees }: Pick<SessionItem, 'attendees'>,
  self: string | undefined,
  reactions: readonly ToldReaction[] = [],
): HomeAttendee[] {
  const hers = attendees.filter((a) => a.person === self)
  const others = attendees.filter((a) => a.person !== self)
  return [...hers, ...others].map(({ person, name }) => {
    const given = reactions.find((r) => r.person === person)
    return {
      person,
      name: person === self ? 'Você' : name,
      ...(given?.rating != null && { rating: given.rating }),
      ...(given?.report && { level: given.report }),
    }
  })
}

export const stateOf = (s: SessionItem): HomeSession['state'] =>
  s.toTell ? 'to-tell' : s.open ? 'open' : 'told'

async function lastSession(
  s: SessionItem,
  shelf: HomeShelf,
  self: string | undefined,
): Promise<HomeSession> {
  const film = s.chosen ?? s.tonight
  const [covers, reactions] = await Promise.all([
    shelf.covers(film ? [film.id] : []),
    s.chosen ? shelf.reactions(s.id) : null,
  ])
  return {
    id: s.id,
    date: s.date,
    people: peopleOf(s, self, reactions ?? undefined),
    ...(film && {
      film: { title: film.title, poster: covers[film.id] ?? null },
    }),
    state: stateOf(s),
    ...(!self && s.attendees.length < 2 && { single: true as const }),
  }
}

async function tonightOf(
  s: SessionItem,
  shelf: HomeShelf,
  self: string | undefined,
): Promise<HomeSessions['tonight']> {
  const films = s.recommendation.slice(0, TONIGHT_TITLES)
  const covers = await shelf.covers(films.map((film) => film.id))
  return {
    id: s.id,
    date: s.date,
    people: peopleOf(s, self).map((p) => p.name),
    films: films.map((film) => film.title),
    posters: films.map((film) => covers[film.id] ?? null),
  }
}

/** The Sessões of `sessions` (the latest first) that Início shows `person`:
 * the ones she was in; with none, the ones she opened for others (#1223). */
export async function homeSessions(
  person: string,
  sessions: readonly SessionItem[],
  shelf: HomeShelf,
  { today, self }: Seen,
): Promise<HomeSessions> {
  const attended = sessions.filter((s) =>
    s.attendees.some((a) => a.person === person),
  )
  const mine = attended.length
    ? attended
    : sessions.filter((s) => s.opener === person)
  const tonight = mine.find((s) => isTonight(s, person, today))
  const others = mine.filter((s) => s !== tonight)
  const [last, ...before] = others
  return {
    today,
    tonight: tonight ? await tonightOf(tonight, shelf, self) : null,
    last: last ? await lastSession(last, shelf, self) : null,
    waiting: before.filter((s) => s.toTell).length,
  }
}
