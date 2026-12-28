import { test } from 'node:test'
import assert from 'node:assert/strict'
import { COUNTRY_SEARCH, countriesFound } from './country-search.ts'

const COUNTRIES = ['África do Sul', 'Alemanha', 'Japão', 'Estados Unidos'].map(
  (name) => ({ name }),
)
const found = (typed: string) =>
  countriesFound(COUNTRIES, typed).map(({ name }) => name)

await test('a country is found by any part of its name, whatever its accents and case', () => {
  assert.deepEqual(found('JAPAO'), ['Japão'])
  assert.deepEqual(found('áfrica'), ['África do Sul'])
  assert.deepEqual(found(' unidos '), ['Estados Unidos'])
})

await test('nothing typed is every country, and one that is not there is none, in words', () => {
  assert.equal(found(' ').length, COUNTRIES.length)
  assert.deepEqual(found('Peru'), [])
  assert.equal(COUNTRY_SEARCH.none(' Peru '), 'Nenhum país com “Peru”.')
})
