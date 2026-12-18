import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  barLabel,
  calendarLines,
  progressGroups,
  progressRow,
  rankDetails,
  ratingsLead,
  showsLine,
  statsOf,
  statsTiles,
  withoutDuration,
  type PersonalStats,
} from './personal-stats.ts'
import { personalClient } from './personal.ts'

const stats: PersonalStats = {
  year: 2025,
  years: [2024, 2025],
  totals: {
    films: 12,
    minutes: 1530,
    withoutDuration: 1,
    directors: 1,
    countries: 3,
  },
  ratings: {
    count: 9,
    mean: 7.46,
    buckets: [0, 0, 0, 0, 1, 1, 2, 3, 1, 1],
    showRatings: 2,
  },
  calendar: {
    streak: { weeks: 3, start: '2025-01-10', end: '2025-01-24' },
    busyDays: 1,
    first: 11,
    repeats: 1,
    released: { inYear: 2, earlier: 10 },
    bars: [{ key: '2025-03', viewings: 4 }],
  },
  decades: [{ decade: 1990, films: 3, mean: null }],
  rankings: {
    genres: [],
    countries: [],
    languages: [],
    directors: [],
    cast: [],
    themes: [],
    moods: [],
  },
  shows: { shows: 1, episodes: 8, minutes: 400, finished: 1 },
  progress: {
    lists: {
      rows: [{ label: 'Criterion Collection', seen: 3, total: 10, note: null }],
      more: 0,
    },
    awards: { rows: [], more: 0 },
    series: {
      rows: [
        { label: 'Trilogia X', seen: 3, total: 3, note: 'completa' },
        { label: 'Saga Y', seen: 2, total: 3, note: 'falta Z (1999)' },
      ],
      more: 4,
    },
    filmLists: { rows: [], more: 0 },
    watchlist: { current: 5, listed: 8, seen: 1 },
  },
}

await test('the stats say her films, hours, directors and countries as the site does (#2113)', () => {
  assert.deepEqual(statsTiles(stats), [
    '12 filmes',
    '26 horas',
    '1 diretor',
    '3 países',
  ])
  assert.equal(
    withoutDuration(1),
    '1 filme sem duração conhecida ficou fora das horas.',
  )
  assert.equal(
    ratingsLead(stats),
    '9 Notas de filmes, média 7,5 de 10. As Notas de 2 séries ficam fora desta conta.',
  )
  assert.equal(
    ratingsLead({
      ratings: { count: 0, mean: null, buckets: [], showRatings: 0 },
    }),
    'Nenhuma Nota nos filmes vistos.',
  )
})

await test("the calendar tells the streak, busy days, Reprises and a year's releases", () => {
  assert.deepEqual(calendarLines(stats), [
    'A maior sequência de semanas com filme: 3 semanas, de 10 jan a 24 jan de 2025.',
    '1 dia com 2 ou mais filmes',
    '11 primeiras vezes · 1 Reprise',
    '2 lançados em 2025 · 10 lançados antes',
  ])
  assert.deepEqual(
    calendarLines({
      year: null,
      calendar: {
        ...stats.calendar,
        streak: { weeks: 1, start: '2024-05-02', end: '2024-05-02' },
        busyDays: 0,
        released: null,
      },
    }),
    [
      'A maior sequência de semanas com filme: 1 semana (2 mai 2024).',
      '11 primeiras vezes · 1 Reprise',
    ],
  )
  assert.equal(barLabel('2025-03'), 'mar.')
  assert.equal(barLabel('2024'), '2024')
})

await test('rankings, decades and Séries de TV in one line each', () => {
  assert.equal(rankDetails({ films: 4, mean: 8.25 }), '4 filmes · média 8,3')
  assert.equal(rankDetails({ films: 1, mean: null }), '1 filme')
  assert.equal(
    showsLine(stats),
    '1 série · 8 episódios · 7 horas · 1 terminada',
  )
  assert.equal(showsLine({ shows: { ...stats.shows, episodes: 0 } }), '')
})

await test("the client asks for a year's stats, or all time, and refuses a broken answer", async () => {
  const asked: unknown[] = []
  const answers: unknown[] = [stats, stats, { totals: {} }]
  const account = personalClient(async (action, body) => {
    asked.push([action, body])
    return answers.shift()
  })
  assert.equal((await account.stats(2025)).totals.films, 12)
  assert.equal((await account.stats()).year, 2025)
  await assert.rejects(account.stats(null))
  assert.throws(() => statsOf(null))
  assert.deepEqual(asked, [
    ['conta', { op: 'ler', path: 'estatisticas', query: { ano: '2025' } }],
    ['conta', { op: 'ler', path: 'estatisticas' }],
    ['conta', { op: 'ler', path: 'estatisticas' }],
  ])
})

await test('Progresso: each group with a film seen, the site\'s words, and the watchlist (#2180)', () => {
  assert.equal(
    progressRow({ label: 'Saga Y', seen: 2, total: 3, note: 'falta Z (1999)' }),
    'Saga Y · 2 de 3 · falta Z (1999)',
  )
  assert.equal(
    progressRow({ label: 'Lista', seen: 1200, total: 2000, note: null }),
    'Lista · 1.200 de 2.000',
  )
  assert.deepEqual(progressGroups(stats), [
    { title: 'Listas', lines: ['Criterion Collection · 3 de 10'] },
    {
      title: 'Séries de filmes',
      lines: [
        'Trilogia X · 3 de 3 · completa',
        'Saga Y · 2 de 3 · falta Z (1999)',
        'E mais 4 no site.',
      ],
    },
    {
      title: 'Watchlist',
      lines: [
        '5 filmes na lista agora. Dos 8 filmes que já estiveram nela, 1 foi visto em 2025.',
      ],
    },
  ])
  assert.deepEqual(
    progressGroups({
      year: null,
      progress: { ...stats.progress, watchlist: null },
    }).map((group) => group.title),
    ['Listas', 'Séries de filmes'],
  )
})
