import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import {
  calendarRequest,
  calendarSearch,
  releaseViews,
  airingLabel,
  calendarKind,
  calendarPeriod,
  nextBroadcast,
  watchCountdown,
  calendarDays,
} from './episode-calendar.ts'

await test('only a signed-in week defaults to followed shows', () => {
  const week = { vista: 'semana', data: '2026-11-16', tipo: 'serie' } as const
  const zone = 'Europe/Lisbon'
  assert.deepEqual(calendarRequest(week, zone, 'bruno'), {
    view: 'week',
    viewer: 'bruno',
    followed: true,
    date: '2026-11-16',
    kinds: ['show'],
    timeZone: zone,
  })
  assert.equal(calendarRequest(week, zone).followed, false)
  assert.equal(
    calendarRequest({ ...week, todas: 'sim' }, zone, 'bruno').followed,
    false,
  )
  assert.deepEqual(
    calendarRequest({ vista: 'temporada' }, zone, 'bruno').kinds,
    ['anime'],
  )
})

await test('a Japanese winter links back to autumn of the previous year', () => {
  assert.deepEqual(calendarPeriod('season', '2027-01-01', '2027-03-31'), {
    label: 'Inverno de 2027',
    previous: '2026-10-01',
    next: '2027-04-01',
  })
  assert.equal(
    calendarPeriod('week', '2026-12-28', '2027-01-03').next,
    '2027-01-04',
  )
})

await test('two unmapped broadcasts stay separate and only the next known instant counts down', () => {
  const day = { id: 'a', date: '2026-11-20', episode: null, airsAt: null }
  const next = { ...day, id: 'b', airsAt: '2026-11-20T12:00:00Z' }
  const items = [day, next, next]
  assert.deepEqual(calendarDays(items), [['2026-11-20', [day, next]]])
  assert.deepEqual(nextBroadcast(items, Date.parse('2026-11-20T10:30:00Z')), {
    item: next,
    remaining: '1 h 30 min',
  })
  assert.equal(nextBroadcast(items, Date.parse('2026-11-20T12:00:00Z')), null)
})

await test('the week keeps the anime and series choices from the list', () => {
  assert.equal(calendarKind({ 'sem-tipo': 'anime' }), 'serie')
  assert.equal(calendarKind({ tipo: 'filme,anime' }), 'anime')
  assert.equal(calendarKind({ tipo: 'filme' }), undefined)
  assert.equal(calendarKind({ tipo: 'serie,anime' }), undefined)
})

await test('an unmapped episode with no hour promises neither a season nor a midnight release', () => {
  const item = { season: null, number: 8, time: null, watched: true }
  assert.equal(airingLabel(item, false), 'Episódio 8 · Horário a confirmar')
  assert.equal(
    airingLabel({ ...item, season: 2, time: '21:30' }, true),
    'Temporada 2 · Episódio 8 · 21:30 · Já vi',
  )
})

await test('reduced motion freezes the countdown until motion resumes', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setInterval'], now: 0 })
  const ticks: number[] = []
  let change: (still: boolean) => void = () => assert.fail()
  let removed = false
  const stop = watchCountdown(
    {
      isReduceMotionEnabled: async () => true,
      addEventListener(event, listener) {
        assert.equal(event, 'reduceMotionChanged')
        change = listener
        return {
          remove: () => {
            removed = true
          },
        }
      },
    },
    (now) => ticks.push(now),
    () => assert.fail(),
  )
  await Promise.resolve()
  t.mock.timers.tick(60000)
  assert.deepEqual(ticks, [])
  change(false)
  t.mock.timers.tick(60000)
  change(true)
  t.mock.timers.tick(60000)
  assert.deepEqual(ticks, [60000, 120000])
  change(false)
  stop()
  t.mock.timers.tick(60000)
  assert.deepEqual(ticks, [60000, 120000, 180000])
  assert.equal(removed, true)
})

await test('native week navigation keeps list selections separate from TMDB availability', () => {
  for (const list of [
    {},
    { tipo: 'filme' },
    { tipo: 'serie' },
    { tipo: 'anime' },
    { 'sem-tipo': 'serie' },
  ]) {
    const { week } = releaseViews(list)
    const shown = calendarSearch(week, false)
    assert.deepEqual(calendarRequest(week, 'UTC', 'bruno', false).kinds, [
      'show',
    ])
    assert.deepEqual(releaseViews(shown).list, list)
  }
})
