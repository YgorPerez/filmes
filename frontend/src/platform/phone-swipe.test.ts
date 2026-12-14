import { mutation } from './mutation.fixture'
import { join } from 'node:path'
import { makeEngine, recommendSession } from '@filmes/engine'
import { expect, test } from 'vite-plus/test'
import { useFixture } from '../../../packages/engine/test/fixture'
import { issueSessionLink } from './session-link'
import { phoneDeal, phoneVoteAction } from './phone-swipe'

const ORIGIN = 'https://cinema.example'

const START = { after: null, again: false, away: [] }

test('the Dono’s phone deals turns from her, the others’ sins first; a não swaps the film; other forms are refused', async () => {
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
    const deal = await phoneDeal(session, 'bruno', START, engine, database)
    expect(deal?.turns.map((p) => p.person)).toEqual(['bruno', 'iara'])
    expect(deal?.person).toBe('bruno')
    const [a, b] = deal?.films.map((f) => f.id) ?? []
    if (!a || !b) throw new Error('Expected two films')
    const post = (body: string[][], origin = ORIGIN) =>
      phoneVoteAction(
        mutation(`${ORIGIN}/sessoes/${session}/escolher`, {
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
    const bruno = [
      ['presente', 'bruno'],
      ['nao', a],
      ['sim', b],
    ]
    expect((await post(bruno, 'https://x')).status).toBe(403)
    expect(
      (
        await post([
          ['presente', 'lara'],
          ['nao', a],
        ])
      ).status,
    ).toBe(404)
    expect((await post(bruno)).status).toBe(204)

    // Iara's turn starts with Bruno's sim; his não is out of every deck.
    const next = await phoneDeal(
      session,
      'bruno',
      { after: 'bruno', again: false, away: [] },
      engine,
      database,
    )
    expect(next?.person).toBe('iara')
    expect(next?.films[0]).toMatchObject({ id: b, yes: ['bruno'] })
    expect(next?.films.map((f) => f.id)).not.toContain(a)

    // Iara away: Bruno is the one here, and his sim is the match.
    const alone = await phoneDeal(
      session,
      'bruno',
      { after: 'iara', again: false, away: ['iara'] },
      engine,
      database,
    )
    expect(alone?.person).toBe('bruno')
    expect(alone?.films.map((f) => f.id)).not.toContain(b)
  } finally {
    await engine.dispose()
  }
})
