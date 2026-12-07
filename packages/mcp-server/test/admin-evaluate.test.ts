// The admin tool `evaluate` (#110, avaliar.test), only for a Pessoa with
// `admin: true`: the report and its progress, the weight grid and the
// replay of the Sessions. Apart from admin.test.ts, which it made slow.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'vite-plus/test'
import { ADMIN_ONLY } from '../src/server.ts'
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

test('writes the report and notifies its progress, in order, from the worker', async () => {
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

  const steps: { progress: number; total?: number; message?: string }[] = []
  const result = await c.client.callTool(
    { name: 'evaluate', arguments: {} },
    { onprogress: (event) => void steps.push(event) },
  )

  assert.equal(result.isError, false)
  const [block] = result.content as { text: string }[]
  const evaluation: any = JSON.parse(block!.text)
  assert.equal(evaluation.offline.people.heldOut4Plus, 5)
  assert.ok(existsSync(evaluation.file))
  assert.deepEqual(steps[0], {
    progress: 0,
    total: 100,
    message: 'Lendo o Feedback e os diários',
  })
  assert.ok(steps.length > 2)
  assert.equal(steps.at(-1)?.progress, 100)
  assert.ok(
    steps.slice(1).every((step, i) => step.progress > steps[i]!.progress),
  )
})

test('tries the weight grid without progress, and is admin only', async () => {
  const fixture = useFixture()
  // On this day only Bruno has Notas: the grid measures one Pessoa, not
  // the fixture's four. The engine's tests check the grid itself.
  const vars = {
    FILMES_AVALIACOES: join(fixture.root, 'avaliacoes'),
    FILMES_HOJE: '2025-01-01',
  }
  assert.deepEqual(
    await (await connect(fixture, 'bruno', vars)).error('evaluate'),
    ADMIN_ONLY,
  )
  makeAdmin(fixture, 'bruno')

  const evaluation = await (
    await connect(fixture, 'bruno', vars)
  ).ok('evaluate', { grid: true })

  assert.equal(evaluation.offline.people.people, 1)
  assert.equal(evaluation.grid.best.length, 3)
  assert.ok(existsSync(evaluation.file))
})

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
