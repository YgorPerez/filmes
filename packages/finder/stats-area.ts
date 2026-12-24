import type {
  HouseholdStats,
  PersonalStats,
  Review,
  ReviewTarget,
} from './personal-stats.ts'
import { comparePage } from './stats-compare.ts'
import { groupPage } from './stats-group.ts'
import type { StatsKind } from './stats-page.ts'
import {
  entriesOfPerson,
  personOfKey,
  type StatsPartsPage,
} from './stats-parts.ts'
import type { StatsReads } from './stats-reads.ts'
import {
  reviewPage,
  reviewYears,
  type ReviewPage as ToldYear,
  type ReviewScope,
  type ReviewValues,
} from './stats-review.ts'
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

/** A year not offered yet has neither view nor story. */
export interface ReviewPage extends VisitPage {
  readonly review: Review
  /** The open years over the page; none where there is no choice. */
  readonly years: ReadonlyArray<number>
  /** A Casa's. */
  readonly view: StatsPartsPage | null
  /** A Pessoa's: the kind's story and the year's Estatísticas. */
  readonly story: {
    readonly told: ToldYear
    readonly scope: ReviewScope
    /** Nothing seen of the kind in the year. */
    readonly empty: boolean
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
      entries: async (asked, of, order, offset) => {
        const hers = personOfKey(of)
        if (!hers) return noList()
        const { person } = hers
        const page = await pages.entries(
          { ...asked, person },
          hers.of,
          order,
          offset,
        )
        return entriesOfPerson(person, page)
      },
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
    { year, kind: 'all' },
  )

/** What a story says whatever the kind: a server older than #3323 tells the
 * films' to every one. */
const untold = (values: ReviewValues): ReviewValues => ({
  ...values,
  top: [],
  first: null,
  last: null,
  milestones: [],
})

const reviewVisit = ({ pages, review }: AreaReads, target: ReviewTarget) => {
  const person = 'person' in target ? target.person : undefined
  // One she comes back to is told once.
  const told = new Map<string, Promise<Review>>()
  const tell = (year: number, kind: StatsKind) => {
    const key = `${kind} ${year}`
    const known = told.get(key)
    if (known) return known
    const asked = 'person' in target ? { ...target, kind } : target
    const found = review({ ...asked, year }).catch((error: unknown) => {
      told.delete(key)
      throw error
    })
    told.set(key, found)
    return found
  }
  return statsVisit<ReviewPage>(
    {
      page: async (asked) => {
        const { kind } = asked
        const year = asked.year ?? target.year
        const telling = tell(year, kind)
        // A Pessoa's charts are asked for with her story, not after it.
        const charts = 'person' in target ? pages.page(asked) : null
        // Of a year not offered yet, no one waits for them.
        charts?.catch(() => undefined)
        const found = await telling
        const none = { years: [], view: null, story: null }
        if ('soon' in found) return { ...here({}), ...none, review: found }
        if (!('totals' in found)) {
          const view = groupPage(found.values, year)
          return {
            ...here(view.titles),
            review: found,
            years: reviewYears(found.years ?? [], year),
            view,
            story: null,
          }
        }
        const {
          opening,
          own,
          reviewYears: open,
        } = await (charts ?? pages.page(asked))
        const { values, titles, lists } = opening
        const scope = { own, name: found.name, kind, year }
        const story = reviewPage(
          (found.kind ?? 'films') === kind
            ? found.values
            : untold(found.values),
          values,
          scope,
        )
        return {
          opening: { values, lists, titles: { ...titles, ...story.titles } },
          review: found,
          // As on the site, a year she may see nothing of is not offered.
          years: reviewYears(
            open.filter((one) => values.periods.includes(one)),
            year,
          ),
          view: null,
          story: { told: story, scope, empty: values.titles === 0 },
        }
      },
      titles: pages.titles,
      entries: pages.entries,
    },
    {
      year: target.year,
      kind: ('person' in target && target.kind) || 'all',
      person,
    },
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
