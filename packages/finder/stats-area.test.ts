import { test } from 'node:test'
import assert from 'node:assert/strict'
import type {
  HouseholdStats,
  PersonalStats,
  Review,
  ReviewTarget,
} from './personal-stats.ts'
import { statsArea, type AreaReads, type AreaScreen } from './stats-area.ts'
import type { CompareSideValues } from './stats-compare.ts'
import type { GroupValues } from './stats-group.ts'
import type { AppStatsPage, StatsPosters } from './stats-reads.ts'
import type { StatsValues } from './stats-page.ts'
import type { ReviewValues } from './stats-review.ts'

// The pages of the Estatísticas on the phone and the TV beside one Pessoa's (#3196, spec #3166, D26): what each one
// asks for, and where Back takes her.

const ANA = { key: 'ana', name: 'Você', color: 3, initial: 'A' }
const RUI = { key: 'rui', name: 'Rui', color: 5, initial: 'R' }

const none: StatsPosters = { total: 0, titles: [], late: false }

const GROUP: GroupValues = {
  people: [ANA, RUI],
  sessions: 1,
  told: 0,
  chosen: [],
  pickedBy: [],
  swapped: [],
  moods: [],
  constraints: [],
  satisfaction: [],
  bets: [],
  compatibility: [],
}

const side = (person: typeof ANA): CompareSideValues => ({
  person,
  films: 2,
  mean: 8,
  buckets: [0, 0, 0, 0, 0, 0, 0, 2, 0, 0],
  genres: [{ key: 'Drama', label: 'Drama', films: 2 }],
  directors: [],
  decades: [],
})

const STORY: ReviewValues = {
  top: [{ filmId: 'tt1', title: 'Sal', rating: 9, poster: null }],
  first: null,
  last: null,
  milestones: [],
}

/** A year with a film a month and nothing else to say. */
const YEAR: StatsValues = {
  minutes: 100,
  withoutDuration: 0,
  titles: 1,
  undated: 0,
  numbers: [{ key: 'started', value: 1, titles: 1 }],
  months: [{ key: 'month:03', titles: 1, viewings: 1, episodes: 0 }],
  years: [],
  weekdays: [],
  days: [],
  streak: null,
  ratings: { count: 0, mean: null, bars: [] },
  decades: [],
  crowd: { count: 0, mean: null, shareAbove: null, bars: [] },
  lists: [],
}

/** An area over answers from memory, and what it asked for. */
function visiting(over: Partial<AreaReads> = {}, latest = false) {
  const asked: string[] = []
  const reads: AreaReads = {
    pages: {
      page: async ({ kind, person, year }) => {
        asked.push(`page ${person} ${kind} ${year}`)
        return {
          own: false,
          name: 'Rui',
          reviewYears: [2025, 2024, 2023],
          opening: {
            values: { ...YEAR, periods: [2024, 2025] },
            titles: { total: none },
            lists: {},
          },
        } as unknown as AppStatsPage
      },
      titles: async ({ person }, of) => {
        asked.push(`titles ${person} ${of}`)
        return none
      },
      entries: () => Promise.reject(new Error('not asked')),
    },
    stats: async (year, people) => {
      asked.push(`stats ${people?.join(',')} ${year}`)
      return {
        years: [2024],
        reviewYears: [2025, 2024],
        selected: ['ana'],
        together: {
          group: GROUP,
          compare: { sides: [side(ANA), side(RUI)], pair: null },
        },
      } as unknown as PersonalStats
    },
    household: async (household, year) => {
      asked.push(`casa ${household} ${year}`)
      return { name: 'Casa', values: GROUP } as unknown as HouseholdStats
    },
    review: async (target) => {
      const { year } = target
      const kind = 'person' in target ? target.kind : undefined
      asked.push(`review ${kind} ${year}`)
      return { year, name: 'Rui', kind, totals: {}, values: STORY } as Review
    },
    ...over,
  }
  return { area: statsArea(reads, latest), asked }
}

/** The screen in front, which must be a `kind`. */
function front<K extends AreaScreen['kind']>(
  area: ReturnType<typeof statsArea>,
  kind: K,
) {
  const screen = area.get().screens.at(-1)
  assert.equal(screen?.kind, kind)
  return screen as Extract<AreaScreen, { kind: K }>
}

const RUI_2025: ReviewTarget = { person: 'rui', year: 2025 }

/** What the page in front has, section by section. */
const sectionsOf = (area: ReturnType<typeof statsArea>) =>
  front(area, 'review')
    .visit.get()
    .page?.story?.told.sections.map(({ id }) => id)

await test('a Retrospectiva opens on everything, and each kind has its own story, read once (#3323)', async () => {
  const { area, asked } = visiting()
  area.review(RUI_2025)
  const { visit } = front(area, 'review')
  await visit.open(visit.get().asked)
  const page = visit.get().page
  assert.deepEqual(page?.story?.scope, {
    own: false,
    name: 'Rui',
    kind: 'all',
    year: 2025,
  })
  // The story, then the year's sections, as the site's.
  assert.deepEqual(sectionsOf(area), [
    'maiores-notas',
    'comecadas',
    'calendario',
    'progresso',
  ])
  // The charts' titles and the story's own.
  assert.deepEqual(Object.keys(page?.opening.titles ?? {}).sort(), [
    'favourite',
    'marks',
    'top',
    'total',
  ])
  await visit.open({ ...visit.get().asked, kind: 'anime' })
  assert.ok(sectionsOf(area)?.includes('maiores-notas'))
  await visit.open({ ...visit.get().asked, kind: 'all' })
  assert.deepEqual(asked, [
    'review all 2025',
    'page rui all 2025',
    'review anime 2025',
    'page rui anime 2025',
    'page rui all 2025',
  ])
  area.back()
  front(area, 'whole')
})

await test('a Retrospectiva opens on the kind she came from, and keeps it from year to year', async () => {
  const { area, asked } = visiting()
  area.review({ ...RUI_2025, kind: 'shows' })
  const { visit } = front(area, 'review')
  await visit.open(visit.get().asked)
  // 2023 has nothing this viewer may see.
  assert.deepEqual(visit.get().page?.years, [2025, 2024])
  await visit.open({ ...visit.get().asked, year: 2024 })
  assert.equal(visit.get().page?.story?.scope.year, 2024)
  assert.deepEqual(asked, [
    'review shows 2025',
    'page rui shows 2025',
    'review shows 2024',
    'page rui shows 2024',
  ])
})

await test('a server that tells only the films leaves the other kinds without their story', async () => {
  const { area } = visiting({
    review: async ({ year }) =>
      ({
        year,
        name: 'Rui',
        totals: {},
        values: { ...STORY, sessions: 2, favourite: null },
      }) as unknown as Review,
  })
  area.review(RUI_2025)
  const { visit } = front(area, 'review')
  await visit.open(visit.get().asked)
  assert.deepEqual(sectionsOf(area), [
    'comecadas',
    'calendario',
    'progresso',
    'sessoes',
  ])
  await visit.open({ ...visit.get().asked, kind: 'films' })
  assert.equal(sectionsOf(area)?.[0], 'maiores-notas')
})

await test('a Retrospectiva that did not come is asked for again; one not offered yet has no charts', async () => {
  let failed = false
  const { area } = visiting({
    review: async ({ year }) => {
      if (!failed) {
        failed = true
        throw new Error('offline')
      }
      return { year, name: 'Rui', soon: true }
    },
  })
  area.review(RUI_2025)
  const { visit } = front(area, 'review')
  await visit.open(visit.get().asked)
  assert.equal(visit.get().status, 'failed')
  await visit.open(visit.get().asked)
  assert.equal(visit.get().status, 'ready')
  assert.equal(visit.get().page?.story, null)
})

await test("a Retrospectiva's charts are asked for with its story, not after it", async () => {
  let answer: (story: Review) => void = () => undefined
  const { area, asked } = visiting({
    review: () => new Promise((resolve) => (answer = resolve)),
  })
  area.review(RUI_2025)
  const { visit } = front(area, 'review')
  const opened = visit.open(visit.get().asked)
  assert.deepEqual(asked, ['page rui all 2025'])
  const told = { year: 2025, name: 'Rui', kind: 'all', totals: {} }
  answer({ ...told, values: STORY } as unknown as Review)
  await opened
  assert.equal(visit.get().status, 'ready')
})

await test('two stand side by side, and a bar opens the films of the one it is of', async () => {
  const { area, asked } = visiting()
  area.select(['ana', 'rui'], 2024)
  const { visit } = front(area, 'several')
  await visit.open(visit.get().asked)
  assert.equal(visit.get().page?.sessions, 1)
  await visit.titles('@rui genre:Drama').start()
  assert.deepEqual(asked, ['stats ana,rui 2024', 'titles rui genre:Drama'])
  // One alone has her own page, of the same year.
  area.select(['rui'], 2024)
  front(area, 'whole')
  assert.equal(area.own.get().asked.person, 'rui')
  assert.equal(area.own.get().asked.year, 2024)
})

await test('"Ver todos" of one of several is her own list, and each line opens her titles', async () => {
  const reads: string[] = []
  const { area } = visiting({
    pages: {
      page: () => Promise.reject(new Error('not asked')),
      titles: async ({ person }, of) => {
        reads.push(`titles ${person} ${of}`)
        return none
      },
      entries: async ({ person }, of, order) => {
        reads.push(`entries ${person} ${of} ${order}`)
        const entry = { key: 'directors/Q1', label: 'Ana', titles: 2 }
        return { total: 1, entries: [entry] } as unknown as Awaited<
          ReturnType<AreaReads['pages']['entries']>
        >
      },
    },
  })
  area.select(['ana', 'rui'], 2024)
  const { visit } = front(area, 'several')
  await visit.open(visit.get().asked)
  const list = visit.entries('@rui directors', 'watched')
  await list.start()
  const [line] = list.get().items
  assert.equal(line?.key, '@rui directors/Q1')
  await visit.titles(line!.key).start()
  assert.deepEqual(reads, [
    'entries rui directors watched',
    'titles rui directors/Q1',
  ])
})

await test('a Casa opens over the page, its Retrospectiva over it, and Back undoes one at a time', async () => {
  const { area, asked } = visiting({
    review: async ({ year }) =>
      ({
        year,
        name: 'Casa',
        sessions: 1,
        chosen: [],
        values: GROUP,
      }) as unknown as Review,
  })
  area.household('casa-1', null)
  const casa = front(area, 'household')
  await casa.visit.open(casa.visit.get().asked)
  assert.deepEqual(asked, ['casa casa-1 null'])
  assert.ok(casa.visit.get().page?.view)
  area.review({ household: 'casa-1', year: 2025 })
  const { visit } = front(area, 'review')
  await visit.open(visit.get().asked)
  assert.equal(visit.get().page?.story, null)
  assert.ok(visit.get().page?.view)
  area.back()
  // The very page she left, not a new one.
  assert.equal(front(area, 'household').visit, casa.visit)
})

await test("a Casa's Retrospectiva goes to another year in place, each told once (#3325)", async () => {
  const asked: ReviewTarget[] = []
  const { area } = visiting({
    review: async (target) => {
      asked.push(target)
      return {
        year: target.year,
        name: 'Casa',
        sessions: 1,
        chosen: [],
        values: GROUP,
        years: [2025, 2024],
      } as unknown as Review
    },
  })
  area.review({ household: 'casa-1', year: 2025 })
  const { visit } = front(area, 'review')
  await visit.open(visit.get().asked)
  await visit.open({ ...visit.get().asked, year: 2024 })
  assert.equal(visit.get().page?.review.year, 2024)
  await visit.open({ ...visit.get().asked, year: 2025 })
  assert.equal(visit.get().page?.review.year, 2025)
  assert.deepEqual(asked, [
    { household: 'casa-1', year: 2025 },
    { household: 'casa-1', year: 2024 },
  ])
  // Back leaves the Retrospectiva, not the year.
  area.back()
  front(area, 'whole')
})

await test('Retrospectiva opens on the latest year on offer, or on the page when she has none', async () => {
  const { area } = visiting({}, true)
  front(area, 'latest')
  await area.findLatest()
  assert.equal(front(area, 'review').visit.get().asked.year, 2025)

  const nothing = visiting(
    {
      stats: async () =>
        ({ years: [], selected: ['ana'] }) as unknown as PersonalStats,
    },
    true,
  )
  await nothing.area.findLatest()
  front(nothing.area, 'whole')
})
