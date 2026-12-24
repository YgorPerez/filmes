import { test } from 'node:test'
import assert from 'node:assert/strict'
import { statsOf, type PersonalStats } from './personal-stats.ts'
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
  await phone.review({ ...target, kind: 'anime' })
  await tv.socialReview('bruno', { ...target, kind: 'anime' })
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
      query: { ano: '2026', p: 'bruno', retrospectiva: '1', alvo: 'anime' },
    },
    {
      person: 'bruno',
      people: ['bruno'],
      year: 2026,
      review: true,
      kind: 'anime',
    },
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
