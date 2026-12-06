// "nada violento" (`noViolence`, #539) removes the film with a tag of the
// `violent` group of `tag_vetoes.toml`, in any genre (see the fixture's
// LEIAME: the `tt90539NN` films have 900 votes, Candidatos only with
// `min_votes` lowered).

import { Effect } from 'effect'
import { expect, test } from 'vite-plus/test'
import {
  constraintLabel,
  personVeto,
  readConstraints,
  storedConstraints,
} from '../../../src/index.ts'
import { useFixture, type Fixture } from '../../fixture.ts'
import { engineRecommendation, titles, weightsWith } from '../support.ts'

const all = (fixture: Fixture, noViolence = false) =>
  engineRecommendation(
    fixture,
    { attendees: ['dono'], count: 200, ...(noViolence && { noViolence }) },
    weightsWith(fixture, 'min_votes = 1000', 'min_votes = 900'),
  )

const VIOLENT = ['Tiro Cego', 'Troca de Tiros', 'Briga de Rua']

test('removes the film with a violence tag, by the Genome or by users', async () => {
  const fixture = useFixture()
  expect(titles(await all(fixture))).toEqual(expect.arrayContaining(VIOLENT))

  const out = await all(fixture, true)

  const after = titles(out)
  expect(after).not.toContain('Tiro Cego') // violence 0.8 in the Genome
  expect(after).not.toContain('Troca de Tiros') // shootout by 12 users
  expect(after).toContain('Briga de Rua') // violence 0.6, below the minimum
  expect(out.constraints['no_violence']).toEqual({ removed: 2 })
})

test('the Session stores the request, and it reads "nada violento"', async () => {
  const asked = await Effect.runPromise(readConstraints({ noViolence: true }))

  expect(storedConstraints(asked)).toEqual([{ name: 'no_violence' }])
  expect(constraintLabel({ name: 'no_violence' })).toBe('nada violento')
})

test('violent is also a group for a Veto', async () => {
  const fixture = useFixture()
  await fixture.ok(
    personVeto({
      person: 'dono',
      text: 'não aguenta tiroteio',
      target: 'violent',
      group: true,
    }),
  )

  const after = titles(await all(fixture))
  expect(after).not.toContain('Tiro Cego')
  expect(after).toContain('Briga de Rua')
})
