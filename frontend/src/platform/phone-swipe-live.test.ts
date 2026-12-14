import { mutation } from './mutation.fixture'
// The same phone saves each não the moment she taps it, takes it back on
// Desfazer, and deals a batch of 5 after a deck with no sim (#1586).
import { join } from 'node:path'
import {
  currentVersion,
  makeEngine,
  readSession,
  recommendSession,
  shownFilms,
} from '@filmes/engine'
import { expect, test } from 'vite-plus/test'
import { useFixture } from '../../../packages/engine/test/fixture'
import { issueSessionLink } from './session-link'
import { phoneDeal, phoneVoteAction } from './phone-swipe'

const ORIGIN = 'https://cinema.example'

test('a não alone counts at once, Desfazer brings the film back, and a batch is 5 films', async () => {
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
    await issueSessionLink(session, 'bruno', engine, database, ORIGIN)
    const deal = (ask: Parameters<typeof phoneDeal>[2]) =>
      phoneDeal(session, 'bruno', ask, engine, database)
    const post = (body: string[][]) =>
      phoneVoteAction(
        mutation(`${ORIGIN}/sessoes/${session}/escolher`, {
          method: 'POST',
          headers: {
            origin: ORIGIN,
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
    const start = await deal({ after: null, again: false, away: [] })
    const a = start?.films[0]?.id
    if (!a) throw new Error('Expected a film')
    expect(start?.moods?.length).toBeGreaterThan(0)
    // Conhecido and desconhecido are Painel steps, not Climas (#1647).
    expect(start?.moods).not.toContain('conhecido')
    expect(start?.moods).not.toContain('desconhecido')

    expect(
      (
        await post([
          ['presente', 'bruno'],
          ['nao', a],
        ])
      ).status,
    ).toBe(204)
    const iara = { after: 'bruno', again: false, away: [] }
    expect((await deal(iara))?.films.map((f) => f.id)).not.toContain(a)

    expect(
      (
        await post([
          ['presente', 'bruno'],
          ['desfazer', a],
        ])
      ).status,
    ).toBe(204)
    // Back on the list, after the films of the screen.
    const read = await fixture.ok(readSession(session))
    expect(
      shownFilms(currentVersion(read.frontmatter)).map((f) => f.id),
    ).toContain(a)

    // Her batch: at most 5 films, whatever the list's size.
    const batch = await deal({
      after: 'bruno',
      again: true,
      away: [],
      batch: true,
    })
    expect(batch?.person).toBe('bruno')
    expect(batch?.films.length).toBeLessThanOrEqual(5)
  } finally {
    await engine.dispose()
  }
})
