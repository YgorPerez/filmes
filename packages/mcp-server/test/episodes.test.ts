// The episode actions of the `person` tool (#513): mark the episodes of a
// Série de TV a Pessoa watched, read her progress, unmark one.
import assert from 'node:assert/strict'
import { describe, test } from 'vite-plus/test'
import { useFixture } from '../../engine/test/fixture.ts'
import { connect } from './connect.ts'

describe('person episodes', () => {
  test('marks up to an episode, shows the next one and unmarks', async () => {
    const c = await connect(useFixture())
    const marked = (await c.ok('person', {
      action: 'mark_episodes',
      person: 'iara',
      show: 'tt9050701',
      upTo: 'tt9050712',
    })) as { marked: { code: string }[]; progress: { next: { code: string } } }
    assert.deepEqual(
      marked.marked.map((e) => e.code),
      ['T1E1', 'T1E2'],
    )
    assert.equal(marked.progress.next.code, 'T2E1')

    const rated = (await c.ok('person', {
      action: 'mark_episodes',
      person: 'iara',
      show: 'tt9050701',
      episodes: ['tt9050713'],
      episodeRating: 9,
      date: '2026-11-19',
    })) as { progress: { next: { code: string } } }
    assert.equal(rated.progress.next.code, 'T2E2')

    await c.ok('person', {
      action: 'unmark_episode',
      person: 'iara',
      episode: 'tt9050713',
    })
    const progress = (await c.ok('person', {
      action: 'progress',
      person: 'iara',
    })) as { shows: { show: string; next: { code: string } }[] }
    assert.deepEqual(
      progress.shows.map((s) => [s.show, s.next.code]),
      [['tt9050701', 'T2E1']],
    )
  })

  test('mark_episodes needs the show', async () => {
    const c = await connect(useFixture())
    const out = await c.error('person', {
      action: 'mark_episodes',
      person: 'iara',
      upTo: 'tt9050712',
    })
    assert.equal(out.error.code, 'invalid_usage')
    assert.match(out.error.message, /show/)
  })
})

describe('the Feedback of a Sessão of séries', () => {
  test('record_feedback marks the episodes up to upTo', async () => {
    const c = await connect(useFixture())
    const opened = (await c.ok('recommend', {
      attendees: ['iara'],
      count: 2,
      kind: 'show',
    })) as { session: { id: string } }
    const told = (await c.ok('record_feedback', {
      session: opened.session.id,
      film: 'tt9050701',
      upTo: 'tt9050712',
      ratings: [{ person: 'iara', rating: 8, scale: 10 }],
    })) as { episodes: { code: string }[] }
    assert.deepEqual(
      told.episodes.map((e) => e.code),
      ['T1E1', 'T1E2'],
    )

    const progress = (await c.ok('person', {
      action: 'progress',
      person: 'iara',
    })) as { shows: { show: string; next: { code: string } }[] }
    assert.deepEqual(
      progress.shows.map((s) => [s.show, s.next.code]),
      [['tt9050701', 'T2E1']],
    )
  })
})
