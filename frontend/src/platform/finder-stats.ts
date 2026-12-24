// The whole Estatísticas for the phone and the TV (#3195, spec #3166, D26): what the site's page reads
// (`stats.ts`), as the Pessoa who asks sees it, a page at a time. Server only.
import {
  listHouseholds,
  readVisiblePeople,
  type Engine,
  type StatsListId,
  yearsInReview,
} from '@filmes/engine'
import {
  statsAskOf,
  type AppStatsPage,
  type StatsAsk,
} from '@filmes/finder/stats-reads'
import { moreStatsEntries, moreStatsTitles, statsOpening } from './stats'

type Named = { readonly slug: string; readonly name: string }

/** Who asks: her own page, and whom else she may open. */
export interface StatsReader {
  /** Runs as her. */
  readonly engine: Engine
  readonly self: string
  readonly people: ReadonlyArray<Named>
  /** The one Casa a TV shows; every one of hers without it. */
  readonly household?: string
  /** False for a profile without a Conta, which has no Casa of its own. */
  readonly account: boolean
}

/** Whom her Conta may see, of `allowed` alone when given; null when the
 * engine cannot run here. */
export async function visibleTo(
  engine: Engine,
  allowed?: ReadonlySet<string>,
): Promise<ReadonlyArray<Named> | null> {
  const visible = await engine.run(readVisiblePeople)
  if (visible.exitCode !== 0) return null
  return visible.output
    .filter(({ slug }) => !allowed || allowed.has(slug))
    .map(({ slug, name }) => ({ slug, name }))
}

/** Her Casas, for the way to the Estatísticas of each. */
async function householdsOf({ engine, account, household }: StatsReader) {
  if (!account) return []
  const listed = await engine.run(listHouseholds({}))
  if (listed.exitCode !== 0) return []
  return listed.output.households
    .filter((home) => !household || home.household === household)
    .map((home) => ({ household: home.household, name: home.name }))
}

async function openingPage(
  reader: StatsReader,
  { slug: person, name }: Named,
  { year, kind }: StatsAsk,
): Promise<AppStatsPage | null> {
  const { engine, self, people } = reader
  const [opening, years, households] = await Promise.all([
    // The app draws the page and then asks for its lists.
    statsOpening(engine, { person }, year, kind, false),
    engine.run(yearsInReview({ person })),
    householdsOf(reader),
  ])
  if (opening === null) return null
  return {
    person,
    name,
    own: person === self,
    people,
    households,
    reviewYears: years.exitCode === 0 ? years.output : [],
    opening,
  }
}

/** What a query of the app asks for: `'invalid'` for one no app sends,
 * `'unknown'` for a Pessoa she may not see or a value the page does not
 * have, null when the engine cannot run here. */
export async function readStatsPart(
  reader: StatsReader,
  query: Readonly<Record<string, unknown>>,
): Promise<object | 'invalid' | 'unknown' | null> {
  const ask = statsAskOf(query)
  if (ask === null) return 'invalid'
  const { person = reader.self, year, kind } = ask
  const who = reader.people.find(({ slug }) => slug === person)
  if (!who) return 'unknown'
  if (ask.part === 'page') return openingPage(reader, who, ask)
  const { engine } = reader
  const { of, offset } = ask
  const list =
    ask.part === 'titles'
      ? await moreStatsTitles(engine, { person }, year, kind, { of, offset })
      : await moreStatsEntries(engine, { person }, year, kind, {
          // The engine refuses one the page does not have.
          of: of as StatsListId,
          order: ask.order,
          offset,
        })
  return list ?? 'unknown'
}
