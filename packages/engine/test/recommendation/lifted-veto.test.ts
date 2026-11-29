// A Clima the request asks for lifts the Veto it contradicts (#436): "nunca
// vê romance" with the Clima romântico removes nothing in that
// recommendation and comes back as a warning; the Veto stays, and every
// other request keeps it (see the fixture's LEIAME: Carta de Amor is a
// romance on Wikidata).

import { expect, test } from 'vite-plus/test'
import { personCreate, personVeto } from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'
import { engineRecommendation, titles } from './support.ts'

const addRomanceVeto = async (fixture: Fixture) => {
  await fixture.ok(personCreate({ name: 'Lopo', slug: 'lopo' }))
  await fixture.ok(
    personVeto({
      person: 'lopo',
      text: 'nunca vê romance',
      target: 'Q1054574',
    }),
  )
}

const lopo = (fixture: Fixture, moods: string[]) =>
  engineRecommendation(fixture, {
    attendees: ['dono', 'lopo'],
    count: 100,
    moods,
  })

test('the Clima romântico lifts a Veto to romance, with a warning', async () => {
  const fixture = useFixture()
  await addRomanceVeto(fixture)

  const out = await lopo(fixture, ['romântico'])

  expect(titles(out)).toContain('Carta de Amor')
  expect(out.vetoes.map((v) => v.target)).not.toContain('Q1054574')
  expect(out.warnings).toContain(
    'Lopo tem o Veto "nunca vê romance", mas o pedido é romântico: o Veto não vale nesta Recomendação',
  )
})

test('a request that does not ask for the genre keeps the Veto', async () => {
  const fixture = useFixture()
  await addRomanceVeto(fixture)

  // leve takes in romantic comedy, a subgenre: it does not ask for romance.
  for (const moods of [[], ['leve']]) {
    const out = await lopo(fixture, moods)

    expect(titles(out)).not.toContain('Carta de Amor')
    expect(out.vetoes.map((v) => v.target)).toContain('Q1054574')
    expect(out.warnings.join(' ')).not.toContain('nunca vê romance')
  }
})
