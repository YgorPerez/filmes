// Hoje é este (#398): `billboard` carries tonight's film once a Presente
// voted, and `confirm_tonight` records it as the logged-in Dono and closes
// the Votos.

import assert from 'node:assert/strict'
import { castVotes } from '@filmes/engine'
import { describe, test } from 'vite-plus/test'
import { useFixture } from '../../engine/test/fixture.ts'
import { connect } from './connect.ts'

describe('confirm_tonight', () => {
  test('the Dono confirms the suggestion and the Votos close', async () => {
    const connected = await connect(useFixture())
    const opened = await connected.ok('recommend', {
      attendees: ['dono', 'quim'],
    })
    const session: string = opened.session.id
    const films: string[] = opened.films.map((f: { id: string }) => f.id)
    await connected.fixture.ok(
      castVotes({
        session,
        person: 'quim',
        version: 1,
        votes: films.map((film) => ({ film, vote: 'yes' as const })),
      }),
    )

    const shown = await connected.ok('billboard', { session })
    assert.equal(shown.billboard.tonight.film, films[0])
    assert.equal(shown.billboard.tonight.confirmed, false)
    assert.deepEqual(shown.billboard.tonight.waiting, ['bruno'])

    assert.deepEqual(
      await connected.ok('confirm_tonight', { session, film: films[0] }),
      {
        session: { id: session, file: `sessions/${session}.md` },
        film: films[0],
        title: shown.billboard.tonight.title,
      },
    )
    const after = await connected.ok('billboard', { session })
    assert.equal(after.billboard.tonight.confirmed, true)
    const refused = await connected.fixture.run(
      castVotes({
        session,
        person: 'quim',
        version: 1,
        votes: [{ film: films[1]!, vote: 'no' }],
      }),
    )
    assert.equal(refused.exitCode === 0, false)
  })

  test('a Dono who is not among the Presentes is refused', async () => {
    const fixture = useFixture()
    const bruno = await connect(fixture)
    const opened = await bruno.ok('recommend', { attendees: ['dono', 'quim'] })
    const vera = await connect(fixture, 'vera')

    const refused = await vera.error('confirm_tonight', {
      session: opened.session.id,
      film: opened.films[0].id,
    })

    assert.equal(refused.error.code, 'invalid_usage')
  })
})
