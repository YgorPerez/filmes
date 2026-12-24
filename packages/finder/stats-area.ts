import type {
  HouseholdStats,
  PersonalStats,
  Review,
  ReviewTarget,
} from './personal-stats.ts'
import { comparePage } from './stats-compare.ts'
import { groupPage } from './stats-group.ts'
import type { StatsScope } from './stats-page.ts'
import { personOfKey, type StatsPartsPage } from './stats-parts.ts'
import type { StatsOpening, StatsReads } from './stats-reads.ts'
import { reviewParts } from './stats-review.ts'
import {
  statsVisit,
  store,
  type StatsVisit,
  type VisitPage,
} from './stats-visit.ts'

// The pages of the Estatísticas on the phone and the TV beside one Pessoa's (#3196, spec #3166, D26): several of them
// side by side, a Casa's and each Retrospectiva. Each page is a visit, as the Pessoa's own, so its bars open the same
// lists; and the pages she opened stay in order, so that Back, and the TV on its way back from a title, find them.

/** What the area reads, as the phone's Conta or as the TV's profile. */
export interface AreaReads {
  readonly pages: StatsReads
  readonly stats: (
    year: number | null,
    people?: string[],
  ) => Promise<PersonalStats>
  readonly household: (
    household: string,
    year: number | null,
  ) => Promise<HouseholdStats>
  readonly review: (target: ReviewTarget) => Promise<Review>
}

export interface SeveralPage extends VisitPage {
  readonly stats: PersonalStats
  readonly compare: StatsPartsPage
  /** The Sessões they shared. */
  readonly group: StatsPartsPage
  readonly sessions: number
}

export interface HouseholdPage extends VisitPage {
  readonly stats: HouseholdStats
  readonly view: StatsPartsPage
}

/** The story of a year not offered yet has neither. */
export interface ReviewPage extends VisitPage {
  readonly review: Review
  /** A Casa's. */
  readonly view: StatsPartsPage | null
  /** A Pessoa's: her story over the charts of the year. */
  readonly story: {
    readonly parts: StatsPartsPage['parts']
    readonly values: StatsOpening['values']
    readonly scope: StatsScope
  } | null
}

export type AreaScreen =
  /** The Retrospectiva of the latest year, still to be found. */
  | { readonly kind: 'latest' }
  | { readonly kind: 'whole' }
  | {
      readonly kind: 'several'
      readonly people: readonly string[]
      readonly visit: StatsVisit<SeveralPage>
    }
  | { readonly kind: 'household'; readonly visit: StatsVisit<HouseholdPage> }
  | { readonly kind: 'review'; readonly visit: StatsVisit<ReviewPage> }

const here = (titles: StatsPartsPage['titles']) => ({
  opening: { titles, lists: {} },
})

const noList = () => Promise.reject(new Error('No such list'))

const severalVisit = (
  { pages, stats }: AreaReads,
  people: readonly string[],
  year: number | null,
) =>
  statsVisit<SeveralPage>(
    {
      page: async (asked) => {
        const read = await stats(asked.year, [...people])
        if (!read.together) throw new Error('No comparison')
        const compare = comparePage(read.together.compare)
        const group = groupPage(read.together.group, asked.year)
        return {
          ...here({ ...compare.titles, ...group.titles }),
          stats: read,
          compare,
          group,
          sessions: read.together.group.sessions,
        }
      },
      // What is behind each one's bar is on her own page.
      titles: (asked, of, offset) => {
        const hers = personOfKey(of)
        return hers
          ? pages.titles({ ...asked, person: hers.person }, hers.of, offset)
          : noList()
      },
      entries: noList,
    },
    { year, kind: 'films' },
  )

const householdVisit = (
  reads: AreaReads,
  household: string,
  year: number | null,
) =>
  statsVisit<HouseholdPage>(
    {
      page: async (asked) => {
        const stats = await reads.household(household, asked.year)
        const view = groupPage(stats.values, asked.year)
        return { ...here(view.titles), stats, view }
      },
      titles: noList,
      entries: noList,
    },
    { year, kind: 'films' },
  )

const reviewVisit = ({ pages, review }: AreaReads, target: ReviewTarget) => {
  const person = 'person' in target ? target.person : undefined
  // Another kind is another cut of the same year, told once.
  const told = new Map<number, Promise<Review>>()
  const tell = (year: number) => {
    const known = told.get(year)
    if (known) return known
    const found = review({ ...target, year }).catch((error: unknown) => {
      told.delete(year)
      throw error
    })
    told.set(year, found)
    return found
  }
  return statsVisit<ReviewPage>(
    {
      page: async (asked) => {
        const year = asked.year ?? target.year
        const found = await tell(year)
        if ('soon' in found)
          return { ...here({}), review: found, view: null, story: null }
        if (!('totals' in found)) {
          const view = groupPage(found.values, year)
          return { ...here(view.titles), review: found, view, story: null }
        }
        const { opening, own } = await pages.page(asked)
        // The app reads the story of the films alone, until #3323.
        const { parts, titles } =
          asked.kind === 'shows'
            ? { parts: [], titles: {} }
            : reviewParts(found.values, asked.kind)
        return {
          opening: {
            lists: opening.lists,
            titles: { ...opening.titles, ...titles },
          },
          review: found,
          view: null,
          story: {
            parts,
            values: opening.values,
            scope: { own, name: found.name, kind: asked.kind, year },
          },
        }
      },
      titles: pages.titles,
      entries: pages.entries,
    },
    { year: target.year, kind: 'films', person },
  )
}

export function statsArea(reads: AreaReads, latest = false) {
  const area = store<{ screens: readonly AreaScreen[] }>({
    screens: [{ kind: latest ? 'latest' : 'whole' }],
  })
  const last = (screen: AreaScreen) => {
    area.set({ screens: [...area.get().screens.slice(0, -1), screen] })
  }
  const over = (screen: AreaScreen) => {
    area.set({ screens: [...area.get().screens, screen] })
  }
  const own = statsVisit(reads.pages)
  return {
    get: area.get,
    subscribe: area.subscribe,
    own,
    /** The Retrospectiva of her latest year, or the page, which says there
     * is nothing to look back on. */
    findLatest: async () => {
      const { reviewYears, years, selected } = await reads.stats(null)
      const year = reviewYears?.[0] ?? years.at(-1)
      const person = selected?.[0]
      last(
        year && person
          ? { kind: 'review', visit: reviewVisit(reads, { person, year }) }
          : { kind: 'whole' },
      )
    },
    /** Several stand side by side; one has her whole page. */
    select: (people: readonly string[], year: number | null) => {
      const [only, second] = people
      if (second !== undefined)
        return last({
          kind: 'several',
          people,
          visit: severalVisit(reads, people, year),
        })
      void own.open({ kind: own.get().asked.kind, person: only, year })
      last({ kind: 'whole' })
    },
    household: (household: string, year: number | null) => {
      over({ kind: 'household', visit: householdVisit(reads, household, year) })
    },
    review: (target: ReviewTarget) => {
      over({ kind: 'review', visit: reviewVisit(reads, target) })
    },
    back: () => {
      area.set({ screens: area.get().screens.slice(0, -1) })
    },
  }
}

export type StatsArea = ReturnType<typeof statsArea>

/** The area of each screen, for as long as the app keeps the screen to come back to. */
const areas = new WeakMap<object, StatsArea>()

/** The area `place` had when she left it for a title, or a new one. */
export function keptArea(
  place: object | undefined,
  make: () => StatsArea,
): StatsArea {
  const area = (place && areas.get(place)) ?? make()
  if (place) areas.set(place, area)
  return area
}
