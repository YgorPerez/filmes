import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { prizesStrip, sealOf, titlePrizes, titleScores } from './prizes.ts'

const PALM = { id: 'Q179808', name: 'Palma de Ouro' }
const OSCAR = { id: 'Q102427', name: 'Oscar de melhor filme' }
const CRITERION = { id: 'Q1204187', name: 'Criterion Collection' }
const TOMATOES = { source: 'Rotten Tomatoes', score: 93 }
const METACRITIC = { source: 'Metacritic', score: 81 }

await test('the page of a title gives its prizes and then its lists, and its scores', () => {
  const page = {
    awards: [
      { ...PALM, won: true, text: 'Palma de Ouro' },
      { ...OSCAR, won: false, text: 'indicado ao Oscar de melhor filme' },
    ],
    curatedLists: [{ ...CRITERION, text: 'na Criterion Collection' }],
    critics: [{ ...TOMATOES, text: '93% no Rotten Tomatoes' }],
  }
  assert.deepEqual(titlePrizes(page), [
    { ...PALM, kind: 'win' },
    { ...OSCAR, kind: 'nomination' },
    { ...CRITERION, kind: 'list' },
  ])
  assert.deepEqual(titleScores(page), [TOMATOES])
})

await test('a win, a nomination and a list are told apart in words', () => {
  const { seals } = prizesStrip(
    [
      { ...PALM, kind: 'win' },
      { ...OSCAR, kind: 'nomination' },
      { ...CRITERION, kind: 'list' },
    ],
    [],
  )
  assert.deepEqual(
    seals.map(({ words, name, spoken }) => [words, name, spoken]),
    [
      ['Venceu', 'Palma de Ouro', 'Venceu: Palma de Ouro'],
      [
        'Indicação',
        'Oscar de melhor filme',
        'Indicação: Oscar de melhor filme',
      ],
      ['Lista', 'Criterion Collection', 'Lista: Criterion Collection'],
    ],
  )
})

await test('a meter says its number and its scale', () => {
  const { meters } = prizesStrip([], [TOMATOES, METACRITIC])
  assert.deepEqual(
    meters.map(({ number, scale, spoken }) => [number, scale, spoken]),
    [
      ['93%', 'de 0 a 100%', 'Rotten Tomatoes: 93%, de 0 a 100%'],
      ['81', 'de 0 a 100', 'Metacritic: 81, de 0 a 100'],
    ],
  )
})

await test('the strip is named after what it has', () => {
  const prize = [{ ...PALM, kind: 'win' as const }]
  assert.equal(prizesStrip(prize, [TOMATOES]).title, 'Prêmios e crítica')
  assert.equal(prizesStrip(prize, []).title, 'Prêmios e listas')
  assert.equal(prizesStrip([], [TOMATOES]).title, 'Crítica')
  // An older server gives neither.
  assert.equal(prizesStrip(undefined, undefined).title, undefined)
})

await test('every prize and list of the config has a seal of its own, and any other the general one', () => {
  const ids = ['awards', 'curated_lists'].flatMap((file) =>
    [
      ...readFileSync(
        new URL(`../../config/${file}.toml`, import.meta.url),
        'utf8',
      ).matchAll(/^(Q\d+) =/gm),
    ].map(([, id]) => id!),
  )
  assert.equal(ids.length, 10)
  const seals = ids.map(sealOf)
  assert.equal(new Set(seals).size, ids.length)
  assert.ok(!seals.includes('star'))
  assert.equal(sealOf('Q1'), 'star')
})
