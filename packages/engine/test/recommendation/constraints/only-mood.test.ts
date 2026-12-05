// "só comédia" (`onlyMoods`, #444): only the film of a Clima asked for this
// way stays. A Clima with IMDb genres keeps by them alone (see the
// fixture's LEIAME: Turma do Recreio, Piada Pronta and Riso Contido are
// Comedy in the IMDb; Dia de Feira is a comedy only in Wikidata, with
// "funny" by 12 MovieLens users). A Clima with no IMDb genre keeps the film
// one of its tags backs as the film's own: Dia de Feira's "feel-good" is
// leve.

import { Effect } from 'effect'
import { expect, test } from 'vite-plus/test'
import {
  constraintLabel,
  readConstraints,
  storedConstraints,
} from '../../../src/index.ts'
import { useFixture, type Fixture } from '../../fixture.ts'
import { engineRecommendation, titles, weightsWith } from '../support.ts'

const all = (fixture: Fixture, onlyMoods?: string[]) =>
  engineRecommendation(fixture, {
    attendees: ['dono'],
    count: 100,
    ...(onlyMoods && { onlyMoods }),
  })

const COMEDIES = ['Turma do Recreio', 'Piada Pronta', 'Riso Contido']

test('keeps only the films of one of the Clima IMDb genres', async () => {
  const fixture = useFixture()
  expect(titles(await all(fixture))).toEqual(
    expect.arrayContaining([...COMEDIES, 'Dia de Feira', 'Maré Baixa']),
  )

  const after = titles(await all(fixture, ['pra rir']))

  expect(after).toEqual(expect.arrayContaining(COMEDIES))
  expect(after).not.toContain('Dia de Feira') // funny, but no IMDb Comedy
  expect(after).not.toContain('Maré Baixa')
})

test('"só tenso" keeps the Thriller and leaves the tense war film out (#530)', async () => {
  const fixture = useFixture()
  const after = titles(
    await engineRecommendation(
      fixture,
      { attendees: ['dono'], count: 200, onlyMoods: ['tenso'] },
      weightsWith(fixture, 'min_votes = 1000', 'min_votes = 900'),
    ),
  )

  expect(after).toContain('Cerco Noturno')
  expect(after).not.toContain('Trincheira Fria')
})

test('a Clima with no IMDb genre keeps the film by its own tag', async () => {
  const after = titles(await all(useFixture(), ['leve']))

  expect(after).toContain('Dia de Feira')
  expect(after).not.toContain('Turma do Recreio') // Comedy, "teen"
  expect(after).not.toContain('Maré Baixa')
})

test('two Climas keep the films of either', async () => {
  const after = titles(await all(useFixture(), ['pra rir', 'leve']))

  expect(after).toEqual(expect.arrayContaining([...COMEDIES, 'Dia de Feira']))
  expect(after).not.toContain('Maré Baixa')
})

test('a name outside the vocabulary or of popularity keeps everything and warns', async () => {
  const fixture = useFixture()
  const before = titles(await all(fixture))

  const outside = await all(fixture, ['xpto'])
  const popular = await all(fixture, ['conhecido'])

  expect(titles(outside)).toEqual(before)
  expect(outside.warnings.join(' ')).toContain("o Clima 'xpto'")
  expect(titles(popular)).toEqual(before)
  expect(popular.warnings.join(' ')).toContain(
    "o Clima 'conhecido' só puxa a ordem e não tira filme",
  )
})

test('the Session stores the Climas, and it reads "só assustador ou tenso"', async () => {
  const asked = await Effect.runPromise(
    readConstraints({ onlyMoods: ['assustador', 'tenso', 'assustador'] }),
  )

  expect(storedConstraints(asked)).toEqual([
    { name: 'only_mood', moods: ['assustador', 'tenso'] },
  ])
  expect(
    constraintLabel({ name: 'only_mood', moods: ['assustador', 'tenso'] }),
  ).toBe('só assustador ou tenso')
  const none = await Effect.runPromise(readConstraints({ onlyMoods: [] }))
  expect(none.map((c) => c.name)).not.toContain('only_mood')
})
