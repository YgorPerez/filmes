import assert from 'node:assert/strict'
import { test } from 'node:test'
import { notAired } from './not-aired.ts'

const today = '2026-11-20'
type Day = { airDate?: string; today?: string; unlisted?: boolean }
const on = (airDate: string): Day => ({ airDate, today })
/** Its season's calendar was read, and has no day for it. */
const undated: Day = { today }
/** Its season's calendar was never read. */
const unread: Day = {}

/** One season per list, and what is said of an Episódio of it. */
const said = (
  seasons: Day[][],
  season: number,
  number: number,
  available = (_season: number, _number: number) => true,
) =>
  notAired(
    seasons.flatMap((days, s) =>
      days.map((day, n) => ({
        episode: `tt${s + 1}${n + 1}`,
        season: s + 1,
        number: n + 1,
        code: `T${s + 1}E${n + 1}`,
        title: '',
        ...day,
      })),
    ),
    season,
    number,
    available,
  )

void test('an Episódio still to air says so with its day, and offers the last one that aired', () => {
  const season = [on('2026-11-13'), on(today), on('2026-11-27')]
  assert.deepEqual(said([season], 1, 3), {
    message: 'Este episódio ainda não estreou · Estreia em 27 nov',
    last: {
      episode: 'tt12',
      season: 1,
      number: 2,
      code: 'T1E2',
      title: '',
      label: 'Assistir ao último que estreou · T1E2',
    },
  })
})

void test('one that airs today or already aired is not said to be to air', () => {
  const season = [on('2026-11-13'), on(today)]
  assert.equal(said([season], 1, 1), undefined)
  assert.equal(said([season], 1, 2), undefined)
  assert.equal(said([season], 1, 9), undefined)
})

void test('with no day it is to air, unless a later one aired or nobody read the calendar', () => {
  const aired = on('2026-11-13')
  assert.equal(
    said([[aired, undated]], 1, 2)?.message,
    'Este episódio ainda não estreou · Sem data de estreia',
  )
  assert.equal(said([[undated, aired]], 1, 1), undefined)
  assert.equal(said([[aired, undated], [aired]], 1, 2), undefined)
  assert.ok(said([[aired, undated, on('2026-12-04')]], 1, 2))
  assert.equal(said([[aired, unread]], 1, 2), undefined)
})

void test('one of a season TMDB does not have is to air, and none of those seasons is the last one', () => {
  const unlisted: Day = { unlisted: true }
  const aired = on('2026-11-13')
  assert.deepEqual(
    (({ message, last }) => [message, last?.code])(
      said([[aired, aired], [unlisted], [unlisted]], 3, 1)!,
    ),
    ['Este episódio ainda não estreou · Sem data de estreia', 'T1E2'],
  )
  assert.equal(said([[unlisted], [aired]], 1, 1), undefined)
})

void test('the last one skips what is to air and what does not play here, and may be of a season nobody read', () => {
  const future = on('2026-12-04')
  const last = (...asked: Parameters<typeof said>) => said(...asked)?.last?.code
  assert.equal(
    last(
      [
        [unread, unread],
        [undated, future],
      ],
      2,
      2,
    ),
    'T1E2',
  )
  assert.equal(
    last([[on(today), on(today), future]], 1, 3, (_, n) => n !== 2),
    'T1E1',
  )
  assert.equal(last([[future, future], [unread]], 1, 1), undefined)
})
