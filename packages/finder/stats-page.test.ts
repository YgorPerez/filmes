import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  calendarOf,
  nothingSeen,
  STATS_KINDS,
  statsPage,
  statsSections,
  type StatsValues,
} from './stats-page.ts'
import { STATS_LISTS } from './stats-lists.ts'
import { mostOf, namedMonths } from './stats-trend.ts'
import type { StatsKind } from './stats-kind.ts'

// What Estatísticas shows, on every client (#3193, spec #3166, D26).

const bar = (key: string, titles: number, viewings = titles, episodes = 0) => ({
  key,
  titles,
  viewings,
  episodes,
})

const month = (n: number) => `month:${String(n).padStart(2, '0')}`

const VALUES: StatsValues = {
  minutes: 36_720,
  withoutDuration: 2,
  titles: 211,
  undated: 3,
  numbers: [
    { key: 'films', value: 187, titles: 187 },
    { key: 'shows', value: 24, titles: 24 },
    { key: 'directors', value: 96, titles: 180 },
    { key: 'countries', value: 1, titles: 211 },
    { key: 'streak', value: 6, titles: 14 },
    { key: 'busy', value: 1, titles: 2 },
  ],
  months: Array.from({ length: 12 }, (_, i) =>
    bar(month(i + 1), i === 10 ? 21 : i === 3 ? 21 : 0, 25, 40),
  ),
  years: [bar('year:2023', 3), bar('year:2024', 0), bar('year:2025', 2)],
  weekdays: Array.from({ length: 7 }, (_, i) => bar(`weekday:${i + 1}`, i)),
  days: [],
  streak: { weeks: 6, start: '2025-01-06', end: '2025-02-14' },
  ratings: {
    count: 4,
    mean: 8.2,
    bars: Array.from({ length: 10 }, (_, i) =>
      bar(`rating:${i + 1}`, i === 7 ? 3 : i === 8 ? 1 : 0),
    ),
  },
  decades: [
    { ...bar('decade:1990', 4), rated: 4, mean: 9 },
    { ...bar('decade:2000', 0), rated: 0, mean: null },
    { ...bar('decade:2010', 12), rated: 2, mean: 10 },
  ],
  crowd: {
    count: 5,
    mean: 1,
    shareAbove: 0.6,
    bars: Array.from({ length: 9 }, (_, i) =>
      bar(`crowd:${i - 4}`, i === 1 || i === 7 ? 1 : i === 4 ? 3 : 0),
    ),
  },
  lists: ['directors', 'genres'],
}

const OWN = { own: true, name: 'Olga' }

await test('the calendar has only the views with something in them', () => {
  const views = (year: number | null, more: Partial<StatsValues>) =>
    statsPage(
      { ...VALUES, ...more },
      { ...OWN, kind: 'all', year },
    ).calendar?.views.map(({ id }) => id)
  const days = [bar('day:2025-01-06', 2)]

  assert.deepEqual(views(2025, { days }), ['months', 'days', 'weekdays'])
  assert.deepEqual(views(2025, { weekdays: [], streak: null }), ['months'])
  assert.deepEqual(views(null, { weekdays: [] }), ['months', 'years'])
})

await test('the kinds, in order, with Tudo first', () => {
  assert.deepEqual(
    STATS_KINDS.map(({ label }) => label),
    ['Tudo', 'Filmes', 'Séries', 'Anime'],
  )
})

await test('the time and the counts, each with the words of its number', () => {
  const page = statsPage(VALUES, { ...OWN, kind: 'all', year: null })

  assert.deepEqual(
    [page.time.value, page.time.label],
    ['612 h', 'na frente da tela'],
  )
  assert.match(page.time.note ?? '', /^2 vezes sem duração conhecida/)
  assert.deepEqual(
    page.counts.map(({ value, label, caption }) => [value, label, caption]),
    [
      ['187', 'filmes', '187 filmes'],
      ['24', 'séries', '24 séries'],
      ['96', 'diretores', '96 diretores: 180 títulos'],
      ['1', 'país', '1 país: 211 títulos'],
    ],
  )
  assert.deepEqual(
    page.facts.map(({ caption }) => caption),
    ['6 semanas seguidas: 14 títulos', '1 dia com 2 ou mais: 2 títulos'],
  )
  assert.equal(page.facts[0]?.detail, 'De 6 jan 2025 a 14 fev 2025')
  const short = statsPage(
    { ...VALUES, minutes: 45 },
    { ...OWN, kind: 'all', year: null },
  )
  assert.equal(short.time.value, '45 min')
})

await test('a chart opens on its tallest bar, the later of two', () => {
  const { calendar } = statsPage(VALUES, { ...OWN, kind: 'all', year: null })

  assert.equal(calendar?.title, 'Quando você assistiu')
  assert.equal(calendar?.lead, '3 títulos sem data ficam fora do calendário.')
  assert.deepEqual(
    calendar?.views.map(({ label, chosen }) => [label, chosen]),
    [
      ['Meses', 'month:11'],
      ['Anos', 'year:2023'],
      ['Semana', 'weekday:7'],
    ],
  )
  const [months] = calendar?.views ?? []
  const november = months?.bars[10]
  assert.deepEqual(
    [november?.label, november?.caption, november?.detail],
    ['N', 'Novembro: 21 títulos', '25 vezes e 40 episódios'],
  )
})

const TREND = [
  { month: '2024-12', films: 4, shows: 2, episodes: 31 },
  { month: '2025-01', films: 0, shows: 0, episodes: 0 },
  { month: '2025-02', films: 1, shows: 1, episodes: 1 },
]

const trendOf = (kind: StatsKind, more: Partial<StatsValues> = {}, who = OWN) =>
  statsPage({ ...VALUES, trend: TREND, ...more }, { ...who, kind, year: null })
    .trend

await test('each month has its films and its Séries apart, a month with nothing at zero', () => {
  const trend = trendOf('all')

  assert.equal(trend?.title, 'Mês a mês')
  assert.equal(trend?.lead, '3 títulos sem data ficam fora da linha.')
  assert.deepEqual(
    trend?.lines.map(({ label, values }) => [label, values]),
    [
      ['Filmes', [4, 0, 1]],
      ['Séries', [2, 0, 1]],
    ],
  )
  assert.deepEqual(
    trend?.months.map(({ said }) => said),
    [
      'Dezembro de 2024: 4 filmes, 2 séries e 31 episódios',
      'Janeiro de 2025: 0 filmes e 0 séries',
      'Fevereiro de 2025: 1 filme, 1 série e 1 episódio',
    ],
  )
  assert.deepEqual(
    [trend?.head, ...(trend?.rows ?? [])],
    [
      ['Mês', 'Filmes', 'Séries', 'Episódios'],
      ['Dezembro de 2024', 4, 2, 31],
      ['Janeiro de 2025', 0, 0, 0],
      ['Fevereiro de 2025', 1, 1, 1],
    ],
  )
})

await test('a line counts what the bars of the kind do, and one with nothing is not there', () => {
  const lines = (kind: StatsKind, trend = TREND) =>
    trendOf(kind, { trend })?.lines.map(({ label, values }) => [label, values])
  const films = TREND.map((one) => ({ ...one, shows: 0, episodes: 0 }))
  const shows = TREND.map((one) => ({ ...one, films: 0 }))

  // The bars of Séries are of episodes.
  assert.deepEqual(lines('shows', shows), [['Episódios', [31, 0, 1]]])
  assert.deepEqual(lines('films', films), [['Filmes', [4, 0, 1]]])
  assert.deepEqual(lines('all', films), [['Filmes', [4, 0, 1]]])
  assert.equal(
    trendOf('shows', { trend: shows })?.months[0]?.said,
    'Dezembro de 2024: 2 séries e 31 episódios',
  )
})

await test('the episodes without a day are told too, on the line and on the bars', () => {
  const leads = (kind: StatsKind, undated: number, undatedEpisodes?: number) =>
    [
      trendOf(kind, { undated, undatedEpisodes }),
      calendarOf(
        { ...VALUES, undated, undatedEpisodes },
        { ...OWN, kind, year: null },
      ),
    ].map((one) => one?.lead)

  assert.deepEqual(leads('shows', 0, 5), [
    '5 episódios sem data ficam fora da linha.',
    '5 episódios sem data ficam fora do calendário.',
  ])
  assert.deepEqual(leads('shows', 2, 1), [
    '2 séries e 1 episódio sem data ficam fora da linha.',
    '2 séries e 1 episódio sem data ficam fora do calendário.',
  ])
  assert.equal(leads('all', 0, 1)[0], '1 episódio sem data fica fora da linha.')
  // An older server says nothing of them.
  assert.equal(leads('all', 1)[0], '1 título sem data fica fora da linha.')
})

await test('the top of the drawing is its tallest month, and at most five say their name under it', () => {
  const trend = trendOf('all')
  assert.equal(trend && mostOf(trend), 4)
  const under = (count: number) =>
    namedMonths(
      Array.from({ length: count }, (_, i) => ({
        key: `2025-${String(i + 1).padStart(2, '0')}`,
      })),
    ).map(({ at, name }) => [at, name])
  assert.deepEqual(under(3), [
    [0, 'jan 2025'],
    [1, 'fev 2025'],
    [2, 'mar 2025'],
  ])
  assert.deepEqual(
    under(12).map(([at]) => at),
    [0, 3, 6, 9],
  )
})

await test('one month alone has no line, nor has an older server’s answer', () => {
  assert.equal(trendOf('all', { trend: TREND.slice(0, 1) }), null)
  assert.equal(trendOf('all', { trend: [] }), null)
  assert.equal(trendOf('all', { trend: undefined }), null)
  assert.equal(trendOf('all', { undated: 0 })?.lead, null)
})

await test('the line has its place after her Notas', () => {
  const sections = (trend: StatsValues['trend']) =>
    statsSections(
      statsPage({ ...VALUES, trend }, { ...OWN, kind: 'all', year: null }),
    ).map(({ id }) => id)

  assert.deepEqual(sections(TREND).slice(0, 4), [
    'calendario',
    'notas',
    'mes-a-mes',
    'listas',
  ])
  assert.ok(!sections([]).includes('mes-a-mes'))
})

await test('her Notas open on the highest she gave', () => {
  const { ratings } = statsPage(VALUES, { ...OWN, kind: 'films', year: null })

  assert.equal(ratings?.title, 'Suas notas')
  assert.equal(ratings?.lead, '4 notas, média 4,1 de 5 estrelas')
  const [view] = ratings?.views ?? []
  assert.equal(view?.chosen, 'rating:9')
  assert.equal(view?.bars[8]?.label, '4,5')
  assert.equal(view?.bars[8]?.caption, '4,5 estrelas: 1 filme')
})

await test('Séries count episodes, and say of how many', () => {
  const { calendar } = statsPage(VALUES, { ...OWN, kind: 'shows', year: null })
  const [months] = calendar?.views ?? []

  assert.deepEqual(months?.head, ['Mês', 'Episódios', 'Séries'])
  assert.equal(months?.bars[10]?.caption, 'Novembro: 40 episódios, 21 séries')
  assert.deepEqual(months?.rows[10], ['Novembro', 40, 21])
})

await test('a year has its days, and another Pessoa her name', () => {
  const page = statsPage(
    {
      ...VALUES,
      years: [],
      days: [bar('day:2025-06-02', 2), bar('day:2025-06-09', 1)],
    },
    { own: false, name: 'Olga', kind: 'anime', year: 2025 },
  )

  assert.equal(page.calendar?.title, 'Quando Olga assistiu')
  assert.equal(page.ratings?.title, 'Notas de Olga')
  assert.deepEqual(
    page.calendar?.views.map(({ id }) => id),
    ['months', 'days', 'weekdays'],
  )
  const days = page.calendar?.views[1]
  assert.equal(days?.chosen, 'day:2025-06-02')
  assert.equal(days?.bars[1]?.caption, '9 de junho: 1 anime')
})

await test('against IMDb, in stars, open on the furthest above', () => {
  const { crowd } = statsPage(VALUES, { ...OWN, kind: 'all', year: null })

  assert.equal(
    crowd?.lead,
    'Você dá em média 0,5 estrela a mais que o IMDb; em 60% dos títulos, a sua nota é maior. Um 8 do IMDb conta como 4 estrelas.',
  )
  const [view] = crowd?.views ?? []
  assert.equal(view?.chosen, 'crowd:3')
  assert.deepEqual(
    [view?.bars[0]?.label, view?.bars[4]?.label, view?.bars[7]?.caption],
    ['−2', '0', '1,5 estrela acima do IMDb: 1 título'],
  )
  assert.equal(
    view?.bars[0]?.caption,
    '2 estrelas ou mais abaixo do IMDb: 0 títulos',
  )
})

await test('the decades by titles, and by her mean from 3 Notas on', () => {
  const { decades } = statsPage(VALUES, { ...OWN, kind: 'all', year: null })

  assert.equal(decades?.watched.chosen, 'decade:2010')
  assert.equal(decades?.watched.bars[2]?.caption, 'Anos 2010: 12 títulos')
  assert.equal(decades?.rated?.chosen, 'decade:1990')
  assert.deepEqual(
    decades?.rated?.bars.map(({ value }) => value),
    [4.5, 0, 0],
  )
  assert.deepEqual(decades?.rated?.rows, [['Anos 1990', 4.5]])
  // The server says how many; one before it always asked for 3.
  const all = { ...OWN, kind: 'all', year: null } as const
  const asks = { ...VALUES, fewestRated: 1000 }
  assert.equal(statsPage(asks, all).decades?.rated, null)
  assert.match(STATS_LISTS.fewRated(asks), /pede 1.000 títulos/)
  assert.match(STATS_LISTS.fewRated(), /pede 3 títulos/)
})

await test('nothing seen, nothing to choose', () => {
  const page = statsPage(
    {
      minutes: 0,
      withoutDuration: 0,
      titles: 0,
      undated: 0,
      numbers: [],
      months: [],
      years: [],
      weekdays: [],
      days: [],
      streak: null,
      ratings: { count: 0, mean: null, bars: [] },
      decades: [],
      crowd: { count: 0, mean: null, shareAbove: null, bars: [] },
      lists: [],
    },
    { ...OWN, kind: 'all', year: null },
  )

  assert.deepEqual(
    [page.counts, page.facts, page.calendar, page.ratings],
    [[], [], null, null],
  )
  assert.deepEqual(
    [page.who, page.what, page.decades, page.crowd, page.most],
    [[], [], null, null, []],
  )
  assert.equal(
    nothingSeen({ ...OWN, kind: 'shows', year: null }),
    'Você ainda não tem nenhuma série no Diário.',
  )
  assert.equal(
    nothingSeen({ own: false, name: 'Quim', kind: 'all', year: 2024 }),
    'Quim não tem nenhum título com data em 2024.',
  )
})
