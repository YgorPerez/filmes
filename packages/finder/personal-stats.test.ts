import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  barLabel,
  calendarLines,
  rankDetails,
  ratingsLead,
  showsLine,
  statsOf,
  statsTiles,
  viewingsLine,
  totalHours,
  withoutDuration,
  type PersonalStats,
} from './personal-stats.ts'
import { finderClient } from './client.ts'
import { personalClient } from './personal.ts'

await test('phone and TV keep the year, scope and actor when opening a review (#2368)', async () => {
  const seen: unknown[] = []
  const reply = async (_: string, body?: unknown) => {
    seen.push(body)
    return { name: 'Bruno', year: 2026, soon: true }
  }
  const phone = personalClient(reply)
  const tv = finderClient(reply)
  const target = { person: 'bruno', year: 2026 }
  await phone.review(target)
  await tv.socialReview('bruno', target)
  await phone.review({ household: 'sala', year: 2026 })
  await tv.socialReview('bruno', { household: 'sala', year: 2026 })
  assert.deepEqual(seen, [
    {
      op: 'ler',
      path: 'estatisticas',
      query: { ano: '2026', p: 'bruno', retrospectiva: '1' },
    },
    { person: 'bruno', people: ['bruno'], year: 2026, review: true },
    {
      op: 'ler',
      path: 'estatisticas',
      query: { ano: '2026', casa: 'sala', retrospectiva: '1' },
    },
    {
      person: 'bruno',
      people: ['bruno'],
      household: 'sala',
      year: 2026,
      review: true,
    },
  ])
  await assert.rejects(phone.review({ person: 'bruno', year: 1901 }))
})

const stats: PersonalStats = {
  year: 2025,
  years: [2024, 2025],
  totals: {
    films: 12,
    viewings: 15,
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
  rankings: { genres: [], countries: [], directors: [], cast: [] },
  shows: { shows: 1, episodes: 8, minutes: 400, finished: 1 },
}

await test('the stats say how many times she saw them (#2959)', () => {
  assert.equal(viewingsLine(stats), 'Vistos 15 vezes, com as Reprises.')
  const once = { ...stats.totals, films: 1, viewings: 1 }
  assert.equal(viewingsLine({ totals: once }), 'Visto 1 vez.')
  assert.equal(viewingsLine({ totals: { ...once, films: 0, viewings: 0 } }), '')
})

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
    '9 Notas de filmes, média 3,7 de 5 estrelas. As Notas de 2 séries ficam fora desta conta.',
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
  assert.equal(
    rankDetails({ films: 4, mean: 8.25 }),
    '4 filmes · média 4,1 de 5 estrelas',
  )
  assert.equal(rankDetails({ films: 1, mean: null }), '1 filme')
  assert.equal(
    showsLine(stats),
    '1 série · 8 episódios · 7 horas · 1 terminada',
  )
  assert.equal(
    showsLine({ shows: { ...stats.shows, episodes: 0 } }),
    '1 série · 0 episódios · 7 horas · 1 terminada',
  )
  assert.equal(totalHours(stats), '32 horas no total')
})

await test("the client asks for a year's stats, or all time, and refuses a broken answer", async () => {
  const asked: unknown[] = []
  const answers: unknown[] = [stats, stats, stats, { totals: {} }]
  const account = personalClient(async (action, body) => {
    asked.push([action, body])
    return answers.shift()
  })
  assert.equal((await account.stats(2025)).totals.films, 12)
  assert.equal((await account.stats()).year, 2025)
  assert.equal((await account.stats(2025, ['bruno', 'iara'])).year, 2025)
  await assert.rejects(account.stats(null))
  assert.throws(() => statsOf(null))
  assert.deepEqual(asked, [
    ['conta', { op: 'ler', path: 'estatisticas', query: { ano: '2025' } }],
    ['conta', { op: 'ler', path: 'estatisticas' }],
    [
      'conta',
      {
        op: 'ler',
        path: 'estatisticas',
        query: { ano: '2025', p: 'bruno,iara' },
      },
    ],
    ['conta', { op: 'ler', path: 'estatisticas' }],
  ])
})
