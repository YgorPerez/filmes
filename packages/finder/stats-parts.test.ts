import { test } from 'node:test'
import assert from 'node:assert/strict'
import { comparePage, type CompareValues } from './stats-compare.ts'
import { groupPage, type GroupValues } from './stats-group.ts'
import {
  openingBehind,
  personKey,
  personOfKey,
  type StatsPart,
} from './stats-parts.ts'
import { behindBar, posterName, type StatsValues } from './stats-page.ts'
import {
  reviewFacts,
  reviewLead,
  reviewPage,
  reviewParts,
  reviewYears,
  type ReviewValues,
} from './stats-review.ts'

// What the pages about several Pessoas and the Retrospectivas show, on every client (#3196, spec #3166, D26).

const ANA = { key: 'ana', name: 'Você', color: 3, initial: 'A' }
const RUI = { key: 'rui', name: 'Rui', color: 5, initial: 'R' }

const chosen = (
  session: string,
  date: string,
  film: string,
  over: Partial<GroupValues['chosen'][number]> = {},
): GroupValues['chosen'][number] => ({
  session,
  date,
  film,
  title: film,
  poster: null,
  pickedBy: [],
  moods: [],
  constraints: [],
  reactions: [],
  ...over,
})

const GROUP: GroupValues = {
  people: [ANA, RUI],
  sessions: 5,
  told: 3,
  versionsPerSession: 2.6,
  chosen: [
    chosen('s3', '2025-11-15', 'Sal', {
      pickedBy: ['ana'],
      moods: ['leve'],
      reactions: [
        { person: ANA, rating: 8, reaction: null },
        { person: RUI, rating: null, reaction: 'disliked' },
      ],
    }),
    chosen('s2', '2025-11-02', 'Sal', { constraints: ['até 2h'] }),
    chosen('s1', '2024-03-08', 'Fronteira', { pickedBy: ['ana', 'rui'] }),
  ],
  pickedBy: [
    { name: 'Você', person: ANA, count: 2 },
    { name: 'Rui', person: RUI, count: 1 },
    { name: 'Outro Presente', person: null, count: 1 },
  ],
  swapped: [
    {
      film: 'x',
      title: 'Barulho',
      poster: null,
      count: 3,
      by: ['você', 'Rui'],
    },
  ],
  moods: [
    { name: 'leve', count: 2 },
    { name: 'pra pensar', count: 1 },
  ],
  constraints: [{ name: 'até 2h', count: 1 }],
  satisfaction: [
    {
      session: 's2',
      date: '2025-11-15',
      people: { ana: 0.5, rui: null },
      disagreement: null,
    },
    {
      session: 's3',
      date: '2025-11-15',
      people: { ana: 0.8, rui: 0.64 },
      disagreement: 0.16,
    },
  ],
  bets: [{ person: 'ana', successes: 3, failures: 1 }],
  compatibility: [],
}

const partOf = <P extends StatsPart['part']>(
  parts: readonly StatsPart[],
  id: string,
  part: P,
) => {
  const found = parts.find((one) => one.id === id)
  assert.equal(found?.part, part)
  return found as Extract<StatsPart, { part: P }>
}

await test('a group counts its Sessões and opens the films behind each value', () => {
  const page = groupPage(GROUP, null)
  assert.equal(page.hero?.value, '3')
  assert.deepEqual(
    page.counts.map(({ value, label }) => `${value} ${label}`),
    ['5 Sessões', '3 contadas'],
  )
  assert.equal(page.note, 'Cada Sessão precisou, em média, de 2 refazeres.')

  // The month with the most opens, with both nights of the same film.
  const { chart } = partOf(page.parts, 'escolhidos', 'chart')
  const [months] = chart.views
  assert.equal(months.chosen, 'month:11')
  const inNovember = page.titles['month:11']!
  assert.deepEqual(
    inNovember.titles.map((title) => title.session),
    ['s3', 's2'],
  )
  assert.equal(
    posterName(inNovember.titles[0]!, ['15 nov 2025']),
    'Sal, 15 nov 2025, Você 4 de 5 estrelas, Rui não gostou',
  )
  assert.deepEqual(
    chart.views.map(({ id }) => id),
    ['months', 'years', 'weekdays'],
  )

  const picked = partOf(page.parts, 'puxou', 'lines').lines
  assert.deepEqual(
    picked.map(({ caption, people, behind }) => [
      caption,
      people.map(({ color }) => color),
      behind.map(({ of }) => page.titles[of]?.total),
    ]),
    [
      ['Você: 2 títulos', [3], [2]],
      ['Rui: 1 título', [5], [1]],
      // Someone this client does not name opens nothing.
      ['Outro Presente: 1 título', [], []],
    ],
  )
  const moods = partOf(page.parts, 'climas', 'lines').lines
  assert.deepEqual(
    moods.map(({ caption, behind }) => [caption, behind.length]),
    [
      ['Leve: 2 Sessões', 1],
      ['Pra pensar: 1 Sessão', 0],
    ],
  )
})

await test('what a page opens on comes with it: the chosen bar and the first line that opens', () => {
  const page = groupPage(GROUP, null)
  assert.deepEqual(openingBehind(page.parts), [
    'month:11',
    'picked:ana',
    'session:s3',
    'mood:leve',
    'asked:até 2h',
  ])
  for (const key of openingBehind(page.parts)) assert.ok(page.titles[key], key)
})

await test('the Satisfação stands side by side, each one named, and opens on the last Sessão', () => {
  const { chart } = partOf(groupPage(GROUP, null).parts, 'satisfacao', 'chart')
  const [view] = chart.views
  assert.deepEqual(view.people, [ANA, RUI])
  assert.equal(view.chosen, 'session:s3')
  assert.equal(view.bars[0]?.caption, '15 nov 2025: Você 50%, Rui sem reação')
  assert.deepEqual(view.head, ['Sessão', 'Você', 'Rui'])
  assert.deepEqual(view.rows, [
    ['15 nov 2025', '50%', 'sem reação'],
    ['15 nov 2025 · 2', '80%', '64%'],
  ])
  assert.deepEqual(behindBar(view.bars[1]!), [
    { of: 'session:s3', caption: '15 nov 2025 · 2: Sal' },
  ])
  // One Pessoa alone has nobody to stand beside.
  const alone = groupPage({ ...GROUP, people: [ANA] }, null)
  assert.ok(!alone.parts.some(({ id }) => id === 'satisfacao'))
})

await test('a Retrospectiva of many tells what they liked most, and how each ended the year', () => {
  const { versionsPerSession: _, ...values } = GROUP
  const page = groupPage(
    {
      ...values,
      satisfaction: GROUP.satisfaction.slice(-1),
      review: {
        liked: { session: 's3', mean: 9 },
        divided: { session: 's2' },
      },
    },
    2025,
  )
  assert.equal(page.note, null)
  assert.deepEqual(
    page.parts.slice(0, 2).map(({ id, lead }) => [id, lead]),
    [
      ['mais-querido', 'Média 4,5 de 5 estrelas.'],
      ['mais-dividiu', 'A maior distância entre a reação de um e a de outro.'],
    ],
  )
  // A film a child's limit took out has no part of its own.
  const without = groupPage(
    {
      ...values,
      chosen: [],
      review: { liked: { session: 's3', mean: 9 }, divided: null },
    },
    2025,
  )
  assert.ok(!without.parts.some(({ id }) => id === 'mais-querido'))
  const standing = partOf(page.parts, 'satisfacao', 'lines')
  assert.deepEqual(
    standing.lines.map(({ caption }) => caption),
    ['Você: 80%', 'Rui: 64%'],
  )
  assert.equal(
    standing.note,
    'Discordância: 16% entre o mais e o menos satisfeito.',
  )
})

await test('a group with nothing told says so', () => {
  const page = groupPage(
    { ...GROUP, told: 0, chosen: [], pickedBy: [], satisfaction: [] },
    null,
  )
  assert.equal(page.hero, null)
  assert.match(
    partOf(page.parts, 'escolhidos', 'words').lead!,
    /Nenhuma Sessão contada ainda/,
  )
})

const side = (
  person: CompareValues['sides'][number]['person'],
  films: number,
  buckets: number[],
  drama: number,
) => ({
  person,
  films,
  mean: 7.6,
  buckets,
  genres: [{ key: 'Drama', label: 'Drama', films: drama }],
  directors: [],
  decades: [
    { decade: 1990, films: films / 2 },
    { decade: 2000, films: films / 4 },
  ],
})

const COMPARED: CompareValues = {
  sides: [
    side(ANA, 100, [0, 0, 0, 0, 0, 0, 0, 5, 5, 0], 50),
    side(RUI, 20, [0, 0, 0, 0, 0, 0, 0, 1, 0, 0], 2),
  ],
  pair: {
    agreement: 0.72,
    bothSeen: 12,
    shared: 1,
    minShared: 5,
    bothLoved: [{ id: 'x', title: 'Sal', poster: null, ratings: [9, 10] }],
    disagreements: [],
  },
}

await test('a comparison is a share of each one’s films, and opens hers', () => {
  const page = comparePage(COMPARED)
  assert.deepEqual(
    page.counts.map(({ caption }) => caption),
    ['72% de acordo', '12 filmes vistos em comum', '1 filme com nota em comum'],
  )
  const [ratings] = partOf(page.parts, 'notas', 'chart').chart.views
  // The latest of the Notas where they are furthest apart.
  assert.equal(ratings.chosen, 'rating:9')
  assert.equal(ratings.bars[7]?.caption, '4 estrelas: Você 50%, Rui 100%')
  assert.deepEqual(ratings.bars[8]?.behind, [
    { of: '@ana rating:9', caption: 'Você, 4,5 estrelas: 5 filmes' },
  ])
  const [drama] = partOf(page.parts, 'generos', 'lines').lines
  assert.equal(drama?.caption, 'Drama: Você 50%, Rui 10%')
  assert.deepEqual(
    drama?.behind.map(({ of }) => of),
    ['@ana genres/Drama', '@rui genres/Drama'],
  )
  // "Ver todos" has the whole list of each.
  assert.deepEqual(
    partOf(page.parts, 'generos', 'lines').all?.map(({ of, person }) => [
      of,
      person.name,
    ]),
    [
      ['@ana genres', 'Você'],
      ['@rui genres', 'Rui'],
    ],
  )
  // No director in either's most watched: no section that says nothing.
  assert.ok(!page.parts.some(({ id }) => id === 'diretores'))
  assert.equal(page.titles.loved?.titles[0]?.said?.[1]?.rating, 10)
  assert.equal(
    partOf(page.parts, 'discordam', 'words').lead,
    'Aparece a partir de 5 filmes com nota em comum.',
  )
})

await test('a comparison keeps every decade, the small ones too', () => {
  const [ana, rui] = COMPARED.sides
  const decades = [
    { decade: 1950, films: 1 },
    { decade: 1990, films: 99 },
  ]
  const page = comparePage({
    ...COMPARED,
    sides: [{ ...ana!, decades }, rui!],
  })
  const [view] = partOf(page.parts, 'decadas', 'chart').chart.views
  assert.deepEqual(
    view.bars.map(({ caption }) => caption),
    [
      'Anos 1950: Você 1%, Rui nenhum filme',
      'Anos 1990: Você 99%, Rui 50%',
      'Anos 2000: Você nenhum filme, Rui 25%',
    ],
  )
})

await test('a key says whose titles it opens', () => {
  assert.deepEqual(personOfKey(personKey('ana', 'directors/Q1')), {
    person: 'ana',
    of: 'directors/Q1',
  })
  assert.equal(personOfKey('mood:pra pensar'), null)
})

const seen = (count: number, filmId: string, date: string) => ({
  count,
  filmId,
  date,
  title: filmId,
  rating: null,
  poster: null,
})

const REVIEW: ReviewValues = {
  top: [{ filmId: 'a', title: 'Sal', rating: 10, poster: null }],
  first: seen(1, 'a', '2025-01-05'),
  last: seen(50, 'a', '2025-12-30'),
  milestones: [seen(50, 'a', '2025-12-30')],
  sessions: 1,
  favourite: null,
}

await test('the highest Notas say how many she rated in the year', () => {
  const { titles } = reviewParts(REVIEW, 'films', [], 12)
  assert.equal(titles.top?.titles.length, 1)
  assert.equal(titles.top?.total, 12)
})

await test('a year’s story: the best, its marks once each, and the Sessões only when they came', () => {
  const { parts, titles } = reviewParts(REVIEW, 'films')
  assert.deepEqual(
    parts.map(({ id, lead }) => [id, lead]),
    [
      ['maiores-notas', null],
      ['marcos', null],
      ['sessoes', '1 Sessão no ano.'],
    ],
  )
  assert.deepEqual(
    titles.marks?.titles.map(({ under }) => under),
    [
      ['O primeiro', '5 jan'],
      ['O último', '30 dez'],
    ],
  )
  const { sessions: _, favourite: __, ...open } = REVIEW
  assert.ok(!reviewParts(open, 'all').parts.some(({ id }) => id === 'sessoes'))
})

/** Vila Serena, by its first and its last episode of the year. */
const episode = (date: string) => ({
  ...seen(0, 'vila', date),
  count: null,
  kind: 'show' as const,
})

const SHOWS: ReviewValues = {
  top: [
    { filmId: 'vila', title: 'Vila', rating: 9, poster: null, kind: 'show' },
  ],
  first: episode('2025-01-02'),
  last: episode('2025-12-20'),
  milestones: [seen(50, 'a', '2025-08-17')],
  sessions: 1,
  favourite: null,
}

const NUMBERS = [
  { key: 'started', value: 2, titles: 2 },
  { key: 'finished', value: 1, titles: 1 },
]

await test('every kind has its story, with what she began and finished; only the films have Sessões', () => {
  const of = (kind: 'all' | 'films' | 'shows' | 'anime') =>
    reviewParts(SHOWS, kind, NUMBERS).parts.map(({ id }) => id)
  const story = ['maiores-notas', 'marcos', 'comecadas', 'terminadas']
  assert.deepEqual(of('all'), [...story, 'sessoes'])
  assert.deepEqual(of('films'), [...story, 'sessoes'])
  assert.deepEqual(of('shows'), story)
  assert.deepEqual(of('anime'), story)

  const { parts, titles } = reviewParts(SHOWS, 'all', NUMBERS)
  // The whole list is the Estatísticas' own, by its key.
  const began = partOf(parts, 'comecadas', 'shelf')
  assert.deepEqual(
    [began.title, began.lead, began.of],
    ['Séries começadas', '2 séries', 'started'],
  )
  // A Série opens its own page.
  assert.equal(titles.top?.titles[0]?.kind, 'show')
  assert.deepEqual(
    titles.marks?.titles.map(({ under }) => under),
    [
      ['O primeiro', '2 jan'],
      ['50º', '17 ago'],
      ['O último', '20 dez'],
    ],
  )
  // Told once: the calendar does not say them again.
  const fact = (key: string) => ({
    key,
    value: '2',
    label: key,
    caption: key,
    detail: null,
  })
  assert.deepEqual(
    reviewFacts([fact('streak'), fact('started'), fact('finished')]).map(
      ({ key }) => key,
    ),
    ['streak'],
  )
})

await test('a Série seen on one day only is one mark', () => {
  const once = { ...SHOWS, last: SHOWS.first, milestones: [] }
  assert.equal(reviewParts(once, 'shows').titles.marks?.total, 1)
})

await test('the lead names what the kind counts, hers or another’s', () => {
  const lead = (kind: 'all' | 'films' | 'shows' | 'anime', own = true) =>
    reviewLead({ own, name: 'Ana', kind, year: 2025 })
  assert.equal(
    lead('all'),
    'O seu 2025, contado pelos filmes e pelas séries que você viu com data.',
  )
  assert.equal(
    lead('films'),
    'O seu 2025, contado pelos filmes que você viu com data.',
  )
  assert.equal(
    lead('shows'),
    'O seu 2025, contado pelas séries que você viu com data.',
  )
  assert.equal(
    lead('anime', false),
    'O 2025 de Ana, contado pelos animes que viu com data.',
  )
})

await test('the years are the open ones, the latest first; one alone is no choice', () => {
  assert.deepEqual(reviewYears([2023, 2025, 2024], 2024), [2025, 2024, 2023])
  assert.deepEqual(reviewYears([2025], 2025), [])
  // A year with nothing, by its address, stands among them.
  assert.deepEqual(reviewYears([2025], 1901), [2025, 1901])
})

const bar = (key: string, titles: number) => ({
  key,
  titles,
  viewings: titles,
  episodes: 0,
})

/** A year with something in every section of the Estatísticas. */
const YEAR: StatsValues = {
  minutes: 600,
  withoutDuration: 0,
  titles: 5,
  undated: 0,
  numbers: [
    ...NUMBERS,
    { key: 'streak', value: 3, titles: 4 },
    { key: 'above', value: 2, titles: 2 },
    { key: 'mostFilms', value: 1, titles: 1 },
  ],
  months: [bar('month:03', 2), bar('month:06', 3)],
  years: [],
  weekdays: [bar('weekday:6', 5)],
  days: [bar('day:2025-03-02', 2)],
  streak: { weeks: 3, start: '2025-03-02', end: '2025-03-20' },
  ratings: { count: 5, mean: 8, bars: [bar('rating:8', 5)] },
  decades: [],
  crowd: { count: 5, mean: 1, shareAbove: 1, bars: [bar('crowd:2', 5)] },
  lists: ['directors', 'genres'],
}

const KINDS = ['all', 'films', 'shows', 'anime'] as const
const scopeOf = (kind: (typeof KINDS)[number], own = true) => ({
  own,
  name: 'Ana',
  kind,
  year: 2025,
})

await test('the year’s Estatísticas follow the story, whole and in order, and the Sessões close it', () => {
  const of = (kind: (typeof KINDS)[number]) =>
    reviewPage(SHOWS, YEAR, scopeOf(kind)).sections.map(({ id }) => id)
  const year = [
    'maiores-notas',
    'marcos',
    'comecadas',
    'terminadas',
    'calendario',
    'notas',
    'listas',
    'imdb',
    'mais-vistos',
    'progresso',
  ]
  assert.deepEqual(of('all'), [...year, 'sessoes'])
  assert.deepEqual(of('films'), [...year, 'sessoes'])
  assert.deepEqual(of('shows'), year)
  assert.deepEqual(of('anime'), year)
})

await test('a Perfil has the same sections, without the Sessões', () => {
  const { sessions: _, favourite: __, ...open } = SHOWS
  for (const kind of KINDS) {
    const hers = reviewPage(SHOWS, YEAR, scopeOf(kind)).sections
    assert.deepEqual(
      reviewPage(open, YEAR, scopeOf(kind, false)).sections.map(({ id }) => id),
      hers.map(({ id }) => id).filter((id) => id !== 'sessoes'),
    )
  }
})

await test('a section with nothing to say is not there, and the calendar opens on its highest bar', () => {
  const { sections, page } = reviewPage(
    SHOWS,
    {
      ...YEAR,
      numbers: NUMBERS,
      ratings: { count: 0, mean: null, bars: [] },
      crowd: { count: 0, mean: null, shareAbove: null, bars: [] },
      lists: [],
    },
    scopeOf('shows'),
  )
  assert.deepEqual(
    sections.map(({ id }) => id),
    [
      'maiores-notas',
      'marcos',
      'comecadas',
      'terminadas',
      'calendario',
      'progresso',
    ],
  )
  assert.equal(page.calendar?.views[0].chosen, 'month:06')
  // The Séries she began are told above it.
  assert.deepEqual(page.facts, [])
})
