// The Sessões on Início (#2944): tonight's and the last one, as the site, the phone and the TV draw them
// (`HomeSessions`, `packages/finder/home-sessions.ts`). The site's landing builds them with the rest of the home; the
// app reads them alone, from `/api/pessoal/sessoes?como=inicio` as her Conta and from `/api/tv/sessoes` for the profile
// chosen on a device of the Casa. Server only.

import {
  chosenReactions,
  filmCovers,
  requestToday,
  type BillboardReaction,
  type Engine,
  type Outcome,
} from '@filmes/engine'
import type {
  HomeAttendee,
  HomeSession,
  HomeSessions,
} from '@filmes/finder/home-sessions'
import { logEngineError } from './engine'
import type { SessionItem } from './sessions'

/** What the home asks the engine besides the Sessões: today, the covers and
 * what each one gave the film of a told Sessão. Null when it cannot say. */
export interface HomeShelf {
  today(): Promise<string | null>
  covers(films: readonly string[]): Promise<Record<string, string | null>>
  reactions(session: string): Promise<readonly BillboardReaction[] | null>
}

/** The outcome's value, or null (logged) when the engine failed. */
function valueOf<A>(outcome: Outcome<A>): A | null {
  if (outcome.exitCode === 0) return outcome.output
  logEngineError(outcome)
  return null
}

export const homeShelf = (engine: Engine): HomeShelf => ({
  today: async () => valueOf(await engine.run(requestToday)),
  covers: async (films) =>
    valueOf(await engine.run(filmCovers({ films }))) ?? {},
  reactions: async (session) =>
    valueOf(await engine.run(chosenReactions({ session }))),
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

/** Who was there, `self` first and as "Você". */
function peopleOf(
  { attendees }: SessionItem,
  self: string | undefined,
  reactions: readonly BillboardReaction[] = [],
): HomeAttendee[] {
  const hers = attendees.filter((a) => a.person === self)
  const others = attendees.filter((a) => a.person !== self)
  return [...hers, ...others].map(({ person, name }) => {
    const given = reactions.find((r) => r.person === person)
    return {
      name: person === self ? 'Você' : name,
      // The engine writes a Nota as text, 1 to 10: "8,3".
      ...(given?.rating && { rating: Number(given.rating.replace(',', '.')) }),
      ...(given?.reaction && { level: given.reaction }),
    }
  })
}

const stateOf = (s: SessionItem): HomeSession['state'] =>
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
    tonight: tonight
      ? {
          id: tonight.id,
          date: tonight.date,
          people: peopleOf(tonight, self).map((p) => p.name),
          films: tonight.recommendation
            .slice(0, TONIGHT_TITLES)
            .map((film) => film.title),
        }
      : null,
    last: last ? await lastSession(last, shelf, self) : null,
    waiting: before.filter((s) => s.toTell).length,
  }
}
