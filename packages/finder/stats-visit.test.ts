import { test } from 'node:test'
import assert from 'node:assert/strict'
import { statsVisit } from './stats-visit.ts'
import type {
  AppStatsPage,
  StatsFace,
  StatsPeriodAsked,
  StatsPosters,
  StatsReads,
} from './stats-reads.ts'

// A visit to the Estatísticas of the app (#3195, spec #3166, D26): what she sees as she cuts the page and chooses.

const titles = (from: number, to: number, total: number): StatsPosters => ({
  total,
  late: false,
  titles: Array.from({ length: to - from }, (_, i) => ({
    id: `tt${from + i}`,
    title: `Filme ${from + i}`,
    rating: 8,
    day: null,
    imdb: 7,
    times: 1,
    poster: null,
  })),
})

const face = (key: string): StatsFace => ({
  key,
  label: key,
  titles: 2,
  rated: 2,
  mean: 8,
  progress: null,
  photo: null,
})

const page = (name: string, of: AppStatsPage['opening']['titles'] = {}) =>
  ({
    person: 'ana',
    name,
    own: true,
    people: [],
    households: [],
    reviewYears: [],
    opening: { values: { periods: [2025] }, titles: of, lists: {} },
  }) as unknown as AppStatsPage

const EVER: StatsPeriodAsked = { year: null, kind: 'all' }

/** A visit over answers from memory, and what it asked for. */
function visiting(over: Partial<StatsReads> = {}) {
  const asked: string[] = []
  const visit = statsVisit({
    page: async ({ kind, year }) => {
      asked.push(`page ${kind} ${year}`)
      return page(`${kind} ${year}`, { total: titles(0, 2, 5) })
    },
    titles: async ({ kind }, of, offset) => {
      asked.push(`${kind} ${of} ${offset}`)
      return titles(offset, Math.min(5, offset + 2), 5)
    },
    entries: async (_, of, order, offset) => {
      asked.push(`${of} ${order} ${offset}`)
      return {
        total: 1,
        entries: [face(`${of}/Q1`)],
        kinds: [],
        late: false,
      }
    },
    ...over,
  })
  return { visit, asked }
}

await test('what came with the page is not asked for again; the rest comes a page at a time', async () => {
  const { visit, asked } = visiting()
  await visit.open(EVER)
  const total = visit.titles('total')
  await total.start()
  assert.equal(total.get().items.length, 2)
  assert.deepEqual(asked, ['page all null'])

  await total.more()
  await total.more()
  await total.more()
  assert.deepEqual(
    total.get().items.map(({ id }) => id),
    ['tt0', 'tt1', 'tt2', 'tt3', 'tt4'],
  )
  assert.equal(total.get().ended, true)
  assert.deepEqual(asked.slice(1), ['all total 2', 'all total 4'])
})

await test('a value she chooses is read once, however often she comes back to it', async () => {
  const { visit, asked } = visiting()
  await visit.open(EVER)
  await Promise.all([
    visit.titles('month:04').start(),
    visit.titles('month:04').start(),
  ])
  await visit.titles('month:04').start()
  await visit.entries('genres', 'rated').start()
  assert.equal(visit.titles('month:04').get().total, 5)
  assert.deepEqual(asked.slice(1), ['all month:04 0', 'genres rated 0'])
})

await test('the page of the last cut she chose stays, whichever answer comes last', async () => {
  const answers: Record<string, (value: AppStatsPage) => void> = {}
  const { visit } = visiting({
    page: ({ kind }) =>
      new Promise((resolve) => {
        answers[kind] = resolve
      }),
  })
  const first = visit.open({ year: null, kind: 'films' })
  const second = visit.open({ year: null, kind: 'anime' })
  answers['anime']!(page('Anime'))
  await second
  answers['films']!(page('Filmes'))
  await first
  assert.equal(visit.get().page?.name, 'Anime')
  assert.equal(visit.get().status, 'ready')
})

await test('another cut starts from its own most telling parts, over the page she had until it comes', async () => {
  const { visit } = visiting()
  await visit.open(EVER)
  visit.pick('calendar', 'years')
  assert.equal(visit.get().picks['calendar'], 'years')

  const next = visit.open({ year: 2025, kind: 'all' })
  assert.equal(visit.get().status, 'waiting')
  assert.equal(visit.get().page?.name, 'all null')
  assert.deepEqual(visit.get().picks, {})
  await next
  assert.equal(visit.get().page?.name, 'all 2025')
  // Its lists are its own.
  assert.equal(visit.titles('year:2025').get().items.length, 0)
})

await test('a list that did not come says so, and is read again', async () => {
  let fails = true
  const { visit } = visiting({
    titles: async (_, _of, offset) => {
      if (fails) throw new Error('offline')
      return titles(offset, 5, 5)
    },
  })
  await visit.open(EVER)
  const total = visit.titles('total')
  await total.more()
  assert.equal(total.get().status, 'failed')
  assert.equal(total.get().items.length, 2)
  fails = false
  await total.retry()
  assert.equal(total.get().status, 'ready')
  assert.equal(total.get().items.length, 5)
})

await test('a list that did not wait for its pictures asks for them once', async () => {
  const { visit, asked } = visiting({
    page: async () =>
      page('Ana', { total: { ...titles(0, 2, 5), late: true } }),
  })
  await visit.open(EVER)
  const total = visit.titles('total')
  await total.start()
  await total.start()
  assert.deepEqual(asked, ['all total 0'])
  assert.equal(total.get().items.length, 2)
})

await test('a page that failed says so, and opens when asked again', async () => {
  let fails = true
  const { visit } = visiting({
    page: async () => {
      if (fails) throw new Error('offline')
      return page('Ana')
    },
  })
  await visit.open(EVER)
  assert.equal(visit.get().status, 'failed')
  fails = false
  await visit.open(visit.get().asked)
  assert.equal(visit.get().status, 'ready')
})

await test('Back leaves the whole list where she opened it, a level at a time', async () => {
  const { visit } = visiting()
  await visit.open(EVER)
  visit.enter(
    { list: 'entries', of: 'directors', order: 'watched', title: 'Diretores' },
    'all/directors',
  )
  visit.enter({ list: 'titles', of: 'directors/Q1', caption: 'Olga' }, 'row/Q1')
  assert.deepEqual(
    visit.get().levels.map(({ list }) => list),
    ['entries', 'titles'],
  )
  assert.equal(visit.get().left, null)

  visit.leave()
  assert.equal(visit.get().left, 'row/Q1')
  visit.leave()
  assert.deepEqual(visit.get().levels, [])
  assert.equal(visit.get().left, 'all/directors')
})

await test('a title she opened is where she comes back to, until she moves on', async () => {
  const { visit } = visiting()
  await visit.open(EVER)
  visit.leaveAt('total/tt1')
  assert.equal(visit.get().left, 'total/tt1')
  visit.leaveAt(null)
  assert.equal(visit.get().left, null)
})
