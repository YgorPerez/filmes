import { test } from 'node:test'
import assert from 'node:assert/strict'
import { finderClient } from './client.ts'
import {
  countriesLine,
  titleCountries,
  titleFlag,
  titleSize,
} from './other-titles.ts'

await test('the countries of a title, or that IMDb names none', () => {
  const title = { title: 'Fyr', codes: [], language: null }
  assert.equal(
    countriesLine({ ...title, countries: ['Alemanha', 'Áustria'] }),
    'Alemanha, Áustria',
  )
  assert.equal(countriesLine({ ...title, countries: [] }), 'País não informado')
})

const named = (
  title: string,
  countries: Record<string, string>,
  language: string | null = null,
) => ({
  title,
  countries: Object.values(countries),
  codes: Object.keys(countries),
  language,
})

await test('a card has the first country with a flag, and how many more use the title', () => {
  assert.deepEqual(titleFlag(named('Fyr', { NO: 'Noruega' })), {
    code: 'NO',
    line: 'Noruega',
  })
  assert.deepEqual(
    titleFlag(
      named('Der Turm', { DE: 'Alemanha', AT: 'Áustria', CH: 'Suíça' }),
    ),
    { code: 'DE', line: 'Alemanha +2' },
  )
  // The world has no flag.
  assert.deepEqual(
    titleFlag(named('The Tower', { XWW: 'Mundial', NZ: 'Nova Zelândia' })),
    { code: 'NZ', line: 'Nova Zelândia +1' },
  )
  assert.deepEqual(titleFlag(named('Маяк', { SUHH: 'União Soviética' })), {
    code: 'SUHH',
    line: 'União Soviética',
  })
  assert.deepEqual(titleFlag(named('Toren', {})), {
    code: '?',
    line: 'País não informado',
  })
})

await test('each country has every title it uses, and the titles with no country come last', () => {
  const countries = titleCountries([
    named('Der Turm', { DE: 'Alemanha', AT: 'Áustria' }, 'de'),
    named('The Tower', { CA: 'Canadá' }, 'en'),
    named('Toren', {}),
    named('La Tour', { CA: 'Canadá', FR: 'França' }, 'fr'),
  ])
  assert.deepEqual(
    countries.map(({ code, name, detail, language }) => [
      code,
      name,
      detail,
      language,
    ]),
    [
      ['DE', 'Alemanha', 'Der Turm', 'de'],
      ['AT', 'Áustria', 'Der Turm', 'de'],
      ['CA', 'Canadá', '2 títulos', null],
      ['FR', 'França', 'La Tour', 'fr'],
      ['?', 'País não informado', 'Toren', null],
    ],
  )
  assert.deepEqual(countries[2]!.titles, [
    { title: 'The Tower', language: 'en', also: null },
    { title: 'La Tour', language: 'fr', also: 'Também: França' },
  ])
  assert.deepEqual(countries[0]!.titles, [
    { title: 'Der Turm', language: 'de', also: 'Também: Áustria' },
  ])
})

await test('a long title is written smaller, and a Chinese letter is as wide as two', () => {
  assert.equal(titleSize('Fyr'), 'short')
  assert.equal(titleSize('砂の灯台'), 'short')
  assert.equal(titleSize('The Fellowship of the Ring of the Towers'), 'medium')
  assert.equal(titleSize('魔戒首部曲：魔戒現身與兩座高塔的故事'), 'medium')
  // One word that would not fit in a line of the large size.
  assert.equal(titleSize('Zandvuurtorenwachter'), 'medium')
  assert.equal(
    titleSize(
      'El faro de arena: la extraordinaria historia de los últimos guardianes de la costa',
    ),
    'long',
  )
})

await test('the app asks for the other titles under titulo, and a server from before them fails the read', async () => {
  const titles = [
    { title: 'Fyr', countries: ['Noruega'], codes: ['NO'], language: 'no' },
  ]
  const asked: unknown[] = []
  let answer: unknown = { titles }
  const client = finderClient(async (path, body) => {
    asked.push([path, body])
    return answer
  })
  assert.deepEqual(await client.otherTitles('bruno', 'tt9000101'), titles)
  assert.deepEqual(asked, [
    ['titulo', { person: 'bruno', film: 'tt9000101', part: 'titles' }],
  ])
  answer = { id: 'tt9000101', about: {} }
  await assert.rejects(client.otherTitles('bruno', 'tt9000101'))
})
