// The admin tool `evaluate` replaying the Sessions (#553), apart from
// admin-evaluate.test.ts, which it made slow.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'vite-plus/test'
import { doc, useFixture, type Fixture } from '../../engine/test/fixture.ts'
import { connect } from './connect.ts'

/** Gives the Pessoa `admin: true` in her file. */
const makeAdmin = (fixture: Fixture, slug: string) => {
  const file = doc('people', `${slug}.md`)
  fixture.docs.write(
    file,
    fixture.docs.read(file).replace(/^---\n/, '---\nadmin: true\n'),
  )
}

test('replays the Sessions without a report (#553)', async () => {
  const fixture = useFixture()
  makeAdmin(fixture, 'bruno')
  const reports = join(fixture.root, 'avaliacoes')
  // In the admin worker, as the app runs it (#1032).
  const c = await connect(
    fixture,
    'bruno',
    { FILMES_AVALIACOES: reports },
    { worker: true },
  )
  const opened = await c.ok('recommend', { attendees: ['bruno'], count: 5 })

  const replay = await c.ok('evaluate', { replaySessions: true })

  assert.deepEqual(
    replay.sessions.map((s: any) => s.top5.map((f: any) => f.id)),
    [opened.films.map((f: any) => f.id)],
  )
  assert.equal(replay.summary.sessions, 1)
  assert.equal(replay.summary.refusedTop5, 0)
  assert.equal(existsSync(reports), false)
})
