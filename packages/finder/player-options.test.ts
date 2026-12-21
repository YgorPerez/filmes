import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  PLAYER_BAR_ACTIONS,
  PLAYER_OPTION_ROWS,
  playerEpisodes,
} from './player-options.ts'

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

void test('Velocidade is right below Fonte and the rarely used rows come after', () => {
  const labels = PLAYER_OPTION_ROWS.map((row) => row.label)
  assert.equal(labels.indexOf('Velocidade'), labels.indexOf('Fonte') + 1)
  assert.ok(labels.indexOf('Janela flutuante') > labels.indexOf('Qualidade'))
  assert.ok(labels.indexOf('Transmitir') > labels.indexOf('Qualidade'))
  assert.equal(labels.at(-1), 'Você › Reprodução')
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
