// Surpreenda-me (#652): the Session's page draws a film for the logged-in
// Dono, and a refused draw is no page error.
import { makeEngine, recommendSession } from '@filmes/engine'
import { expect, test, vi } from 'vite-plus/test'
import { useFixture } from '../../../packages/engine/test/fixture'
import { surpriseState } from './surprise'

test('draws a film of the list for a Dono among the Presentes, and nothing for another', async () => {
  const fixture = useFixture()
  const engine = makeEngine(fixture.vars)
  const first = await fixture.ok(
    recommendSession({ attendees: ['dono', 'iara'], count: 3 }),
    {},
    { owner: 'bruno' },
  )
  const session = first.session.id
  const films = first.films.map((f) => f.id)

  const drawn = await surpriseState(engine, session, [films[0]!], 'bruno')
  expect(drawn?.after).toEqual([films[0]])
  expect(films.slice(1)).toContain(drawn?.draw?.film)

  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  expect(await surpriseState(engine, session, [], 'iara')).toBeNull()
  log.mockRestore()
})
