import { join } from 'node:path'
import { makeEngine, recommendSession } from '@filmes/engine'
import { expect, test } from 'vite-plus/test'
import { useFixture } from '../../../packages/engine/test/fixture'
import { issueSessionLink } from './session-link'
import { phoneDeck, phoneVoteAction } from './phone-swipe'

const ORIGIN = 'https://cinema.example'

test('the Dono’s phone takes turns from her, and a Presente’s no swaps the film; other forms are refused', async () => {
  const fixture = useFixture()
  const engine = makeEngine(fixture.vars)
  const database = join(fixture.root, 'auth.sqlite')
  try {
    const first = await fixture.ok(
      recommendSession({ attendees: ['iara', 'bruno'], count: 3 }),
      {},
      { owner: 'bruno' },
    )
    const session = first.session.id
    // The link's key, which the phone signs her link with.
    await issueSessionLink(session, 'bruno', engine, database, ORIGIN)
    const deck = await phoneDeck(session, 'bruno', engine, database)
    expect(deck?.turns.map((p) => p.person)).toEqual(['bruno', 'iara'])
    const [a] = deck?.films.map((f) => f.id) ?? []
    if (!a) throw new Error('Expected a film')
    const post = (body: Record<string, string>, origin = ORIGIN) =>
      phoneVoteAction(
        new Request(`${ORIGIN}/sessoes/${session}/escolher`, {
          method: 'POST',
          headers: {
            origin,
            'content-type': 'application/x-www-form-urlencoded',
          },
          body: new URLSearchParams(body).toString(),
        }),
        { person: 'bruno' },
        session,
        engine,
        database,
        ORIGIN,
      )
    expect((await post({ presente: 'iara', nao: a }, 'https://x')).status).toBe(
      403,
    )
    expect((await post({ presente: 'lara', nao: a })).status).toBe(404)
    expect((await post({ presente: 'iara', nao: a })).status).toBe(204)
    const after = await phoneDeck(session, 'bruno', engine, database)
    expect(after?.films.map((f) => f.id)).not.toContain(a)
    expect(after?.version).toBeGreaterThan(deck?.version ?? 0)
  } finally {
    await engine.dispose()
  }
})
