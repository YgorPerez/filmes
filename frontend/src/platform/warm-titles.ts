// What is asked of our addons before a play (#3605): the first titles of each
// Prateleira and of an open Sessão, when a page or a device reads them.
// Server only.
import {
  listHouseholds,
  playbackGate,
  type Billboard,
  type Engine,
} from '@filmes/engine'
import type { TitleCard } from '@filmes/finder/title-card'
import { prewarmer, type WarmTitle } from '../../server/prewarm'
import { valueOrCode } from './engine-log'

const PER_SHELF = 3
const PER_SESSION = 5

/** One for the server, so a title in two Casas is asked for once. */
const warm = prewarmer()

/** Whether a Casa of hers has Reprodução liberada, and plays through the
 * addons rather than a fixed list. */
async function mayPlay(engine: Engine, person: string) {
  if (process.env.FILMES_PLAYBACK_SOURCES !== undefined) return false
  const own = valueOrCode(
    'listHouseholds',
    await engine.run(listHouseholds({}), { owner: person }),
  )
  for (const { household } of own?.households ?? []) {
    const gate = await engine.run(playbackGate(household))
    if (valueOrCode('playbackGate', gate) === 'open') return true
  }
  return false
}

/** The first titles of each of her Prateleiras, by their cards. */
export function warmShelves(
  engine: Engine,
  person: string,
  rows: readonly { films: readonly { id: string }[] }[],
  cards: ReadonlyMap<string, TitleCard>,
) {
  const titles = rows.flatMap(({ films }) =>
    films.slice(0, PER_SHELF).flatMap(({ id }): WarmTitle[] => {
      const card = cards.get(id)
      return card ? [{ film: id, show: card.kind === 'show' }] : []
    }),
  )
  warm(titles, () => mayPlay(engine, person))
}

/** The first titles of an open Sessão, Hoje é este before the rest and, once
 * confirmed, alone. */
export function warmSession(engine: Engine, billboard: Billboard) {
  if (!billboard.open) return
  const { tonight, films, attendees, kind } = billboard
  const listed = tonight?.confirmed ? [] : films.map(({ id }) => id)
  const first = new Set([...(tonight ? [tonight.film] : []), ...listed])
  const titles = [...first]
    .slice(0, PER_SESSION)
    .map((film) => ({ film, show: kind === 'show' }))
  warm(titles, async () => {
    for (const { slug } of attendees)
      if (await mayPlay(engine, slug)) return true
    return false
  })
}
