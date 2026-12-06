// Como foi? (#546): an open Session of the logged-in Dono whose current
// version is from before today is stale, and the home asks how it went.

import { describe, expect, test } from 'vite-plus/test'
import {
  confirmTonight,
  recommendSession,
  recordFeedback,
  staleSessions,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'

const YESTERDAY = { FILMES_HOJE: '2026-11-19' }

const open = async (
  fixture: Fixture,
  attendees: string[],
  vars?: Record<string, string>,
) => (await fixture.ok(recommendSession({ attendees }), vars)).session.id

const stale = (fixture: Fixture, owner?: string) =>
  fixture.ok(staleSessions, undefined, owner === undefined ? {} : { owner })

describe('staleSessions', () => {
  test('lists her open Sessions whose last version is before today', async () => {
    const fixture = useFixture()
    const old = await open(fixture, ['dono', 'iara'], YESTERDAY)
    await open(fixture, ['dono', 'teo'])

    expect(await stale(fixture, 'bruno')).toEqual({
      sessions: [
        {
          id: old,
          date: '2026-11-19',
          attendees: ['bruno', 'iara'],
          tonight: null,
        },
      ],
    })
  })

  test('a Session redone today is not stale', async () => {
    const fixture = useFixture()
    const id = await open(fixture, ['dono', 'iara'], YESTERDAY)
    await fixture.ok(
      recommendSession({ attendees: ['dono', 'iara'], session: id }),
    )

    expect(await stale(fixture, 'bruno')).toEqual({ sessions: [] })
  })

  test('nor one with Feedback, nor one she was not in', async () => {
    const fixture = useFixture()
    const told = await open(fixture, ['dono', 'iara'], YESTERDAY)
    await fixture.ok(recordFeedback({ session: told, film: null }), YESTERDAY)
    await open(fixture, ['dono', 'teo'], YESTERDAY)

    expect(await stale(fixture, 'vera')).toEqual({ sessions: [] })
    expect(await stale(fixture)).toEqual({ sessions: [] })
    expect((await stale(fixture, 'bruno')).sessions.map((s) => s.id)).toEqual([
      '2026-11-19-teo',
    ])
  })

  test('names the film confirmed for tonight', async () => {
    const fixture = useFixture()
    const out = await fixture.ok(
      recommendSession({ attendees: ['dono', 'iara'] }),
      YESTERDAY,
    )
    const film = out.films[0]!
    await fixture.ok(
      confirmTonight({ session: out.session.id, film: film.id }),
      YESTERDAY,
      { owner: 'bruno' },
    )

    const [session] = (await stale(fixture, 'bruno')).sessions
    expect(session?.tonight).toEqual({ film: film.id, title: film.title })
  })
})
