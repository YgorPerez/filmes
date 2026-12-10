// Quem já viu? by saga (#1491): when 2 or more of a Presente's films are of
// one Saga, `seenCheck` names it, with the whole saga in release order and
// what she has seen of it, so the grid shows them as one cover.
import { expect, test } from 'vite-plus/test'
import { recommendSession, seenCheck } from '../../src/index.ts'
import { useFixture } from '../fixture.ts'
import { weightsWith } from '../recommendation/support.ts'

test('two films of the Trilogia do Cais in the grid come as its saga, whole', async () => {
  const fixture = useFixture()
  // Bruno, with 11 Notas, has his own scale; Teo and Rosa are below it.
  const weights = weightsWith(fixture, 'min_ratings = 20', 'min_ratings = 10')
  const opened = await fixture.ok(
    recommendSession({ attendees: ['dono', 'teo', 'rosa'], count: 3 }),
    weights,
    { owner: 'bruno' },
  )
  const check = await fixture.ok(seenCheck(opened.session.id), weights)
  const rosa = check.people.find((p) => p.person === 'rosa')!
  expect(rosa.sagas).toHaveLength(1)
  const [cais] = rosa.sagas
  expect(cais).toMatchObject({
    id: 'Q9016501',
    label: 'Trilogia do Cais',
    listed: ['tt9016501', 'tt9016504'],
  })
  for (const film of cais!.listed)
    expect(rosa.films.map((f) => f.id)).toContain(film)
  // All four, not only the grid's, with what she saw of it.
  expect(cais!.films.map((f) => f.id)).toEqual([
    'tt9016501',
    'tt9016502',
    'tt9016503',
    'tt9016504',
  ])
  expect(cais!.films.some((f) => f.seen)).toBe(true)
  // Teo has the same two films and has seen none of the saga.
  const teo = check.people.find((p) => p.person === 'teo')!
  expect(teo.sagas[0]?.films.every((f) => !f.seen)).toBe(true)
})
