import { airedByNow, asksAirDate } from './dates.ts'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  PLAYER_BAR_ACTIONS,
  PLAYER_OPTION_ROWS,
  optionRowLabel,
  playerEpisodes,
} from './player-options.ts'
import { TV_GUIDE } from './tv-guide.ts'

void test('Android reads the same order and labels as the web', () => {
  const golden = JSON.parse(
    readFileSync(
      new URL('player-options-golden.json', import.meta.url),
      'utf8',
    ),
  ) as unknown
  assert.deepEqual(golden, {
    rows: PLAYER_OPTION_ROWS.map(({ key, label }) => ({ key, label })),
    bar: [...PLAYER_BAR_ACTIONS],
  })
})

void test('the guide of the TVs stands in the place of Ver na TV, by its own name (#4027)', () => {
  const keys = PLAYER_OPTION_ROWS.map((row) => row.key)
  assert.equal(keys.indexOf('guide'), keys.indexOf('tv') + 1)
  assert.equal(optionRowLabel('guide'), TV_GUIDE.title)
})

void test('Velocidade comes first, and Qualidade and Fonte are only in the bar', () => {
  const labels = PLAYER_OPTION_ROWS.map((row) => row.label)
  assert.deepEqual(labels.slice(0, 2), ['Velocidade', 'Imagem'])
  assert.ok(!labels.some((label) => ['Qualidade', 'Fonte'].includes(label)))
  assert.ok(PLAYER_BAR_ACTIONS.includes('Qualidade'))
  assert.deepEqual(labels.slice(-2), ['Você › Reprodução', 'Relatar problema'])
  assert.ok(!PLAYER_BAR_ACTIONS.includes('Velocidade' as never))
})

void test('Episódios marks the current row and keeps earlier playable episodes when there is no next one', () => {
  const episodes = [1, 2, 3].map((number) => ({
    episode: 'tt' + number,
    season: 2,
    number,
    code: 'T2E' + number,
    title: 'Parte ' + number,
  }))
  const result = playerEpisodes(episodes, 2, 3, (_, number) => number !== 2)
  assert.equal(result.nextEpisode, undefined)
  assert.deepEqual(result.seasonEpisodes, [
    { ...episodes[0], label: 'T2E1 · Parte 1', current: false },
    { ...episodes[2], label: 'T2E3 · Parte 3', current: true },
  ])
})

void test('the immediate catalog successor can cross seasons but a later source carries the gap', () => {
  const episodes = [
    [1, 1],
    [1, 2],
    [2, 1],
  ].map(([season, number]) => ({
    episode: 'tt' + season + number,
    season,
    number,
    code: 'T' + season + 'E' + number,
    title: 'Parte ' + number,
  }))
  const onlySecondSeason = (season: number) => season === 2
  const { allEpisodes } = playerEpisodes(episodes, 1, 1, onlySecondSeason)
  assert.deepEqual(
    allEpisodes?.map(({ code, current, unavailable }) => [
      code,
      current,
      unavailable,
    ]),
    [
      ['T1E1', true, false],
      ['T1E2', false, true],
      ['T2E1', false, false],
    ],
  )
  assert.deepEqual(
    playerEpisodes(episodes, 1, 1, onlySecondSeason).nextEpisode,
    { ...episodes[2], missing: episodes[1] },
  )
  assert.deepEqual(
    playerEpisodes(episodes, 1, 2, onlySecondSeason).nextEpisode,
    episodes[2],
  )
  assert.equal(
    playerEpisodes(episodes, 1, 1, () => false).nextEpisode,
    undefined,
  )
})

void test('a future successor stops autoplay without removing manual play or skipping ahead', () => {
  const rows = ['2026-11-19', '2026-11-21', '2026-11-20', undefined].map(
    (airDate, i) => ({
      episode: 'tt' + i,
      number: i + 1,
      season: 1,
      code: 'T1E' + (i + 1),
      title: '',
      airDate,
      today: '2026-11-20',
    }),
  )
  const after = (number: number) => playerEpisodes(rows, 1, number, () => true)
  assert.equal(after(1).nextEpisode, undefined)
  assert.equal(after(1).stillToAir, 'tt1')
  assert.equal(after(2).stillToAir, undefined)
  assert.equal(after(1).allEpisodes?.[1]?.unavailable, false)
  assert.equal(after(2).nextEpisode?.code, 'T1E3')
  assert.equal(after(3).nextEpisode?.code, 'T1E4')
})

void test('the site is asked again only of a day nobody knew', () => {
  assert.equal(asksAirDate({}), true)
  assert.equal(asksAirDate({ airDate: '2026-11-19' }), false)
  assert.equal(asksAirDate({ missing: { code: 'T1E2' } }), false)
})

void test('a withheld episode is the next one once its day arrives, and only then', () => {
  const at = (today: string, available = true) =>
    playerEpisodes(
      ['2026-11-19', '2026-11-21'].map((airDate, i) => ({
        episode: 'tt' + i,
        number: i + 1,
        season: 1,
        code: 'T1E' + (i + 1),
        title: '',
        airDate,
        today,
      })),
      1,
      1,
      () => available,
    )
  const { stillToAir } = at('2026-11-20')
  assert.equal(stillToAir, 'tt1')
  assert.equal(airedByNow('tt1', at('2026-11-21'))?.code, 'T1E2')
  assert.equal(airedByNow('tt1', at('2026-11-22'))?.code, 'T1E2')
  assert.equal(airedByNow('tt1', at('2026-11-20')), undefined)
  assert.equal(airedByNow('tt1', at('2026-11-21', false)), undefined)
  assert.equal(airedByNow('tt9', at('2026-11-21')), undefined)
  assert.equal(airedByNow('tt1', undefined), undefined)
})

void test('an ambiguous successor blocks automatic advance even across seasons', () => {
  for (const season of [1, 2]) {
    const rows = [1, 2, 2, 3].map((number, index) => ({
      episode: 'tt' + index,
      season: number === 1 ? 1 : season,
      number,
      code: 'T' + (number === 1 ? 1 : season) + 'E' + number,
      title: 'Parte',
    }))
    const result = playerEpisodes(rows, 1, 1, () => true)
    assert.deepEqual(result.nextEpisode, { ...rows[3], missing: rows[1] })
    assert.deepEqual(
      result.allEpisodes?.map((e) => e.number),
      [1, 3],
    )
    assert.deepEqual(
      playerEpisodes(rows, season, 2, () => true),
      {},
    )
  }
})

void test('next passes only opted-in filler without a missing-source warning and keeps every episode available', () => {
  const episodes = [1, 2, 3].map((number) => ({
    episode: 'tt' + number,
    season: 1,
    number,
    code: 'T1E' + number,
    title: 'Ep',
    episodeKind: (number === 2 ? 'filler' : 'mixed') as 'filler' | 'mixed',
    skipFiller: number === 2,
  }))
  const { nextEpisode, allEpisodes } = playerEpisodes(
    episodes,
    1,
    1,
    () => true,
  )
  assert.equal(nextEpisode?.code, 'T1E3')
  assert.ok(!('missing' in nextEpisode))
  assert.deepEqual(
    allEpisodes?.map((e) => e.label),
    ['T1E1 · Misto · Ep', 'T1E2 · Filler · Ep', 'T1E3 · Misto · Ep'],
  )
})
