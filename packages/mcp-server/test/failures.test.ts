import assert from 'node:assert/strict'
import { keepFailureReport } from '@filmes/engine'
import { test } from 'vite-plus/test'
import { asAdmin, signUp } from '../../engine/test/data/accounts.ts'
import { useFixture } from '../../engine/test/fixture.ts'
import { jpeg } from '../../engine/test/failures/jpeg.ts'
import { connect } from './connect.ts'

// The Falhas' tools (#2932). The command that drives them has its own test, `frontend/scripts/failures.test.ts`.

const REPORT = { client: 'site', operation: 'playback', code: 'no_source' }

test('only an admin’s Conta reads the Falhas, whatever the edge says of her', async () => {
  const fixture = useFixture()
  const { as } = await signUp(fixture, 'lia-sub', 'Lia Nova')
  const { failure, id } = await fixture.ok(
    keepFailureReport({
      watchers: [],
      report: REPORT,
      button: { image: jpeg() },
    }),
    {},
    as,
  )
  const lia = await connect(
    fixture,
    as.owner,
    {},
    { account: as.account!, admin: true },
  )
  for (const [name, args] of [
    ['failures', {}],
    ['failures', { failure }],
    ['failures', { report: id }],
    ['set_failure_state', { failure, state: 'ignored' }],
  ] as const)
    assert.match((await lia.error(name, args)).error.message, /só um admin/)

  const admin = await asAdmin(fixture)
  const ana = await connect(
    fixture,
    admin.owner,
    {},
    { account: admin.account! },
  )
  const { failures } = await ana.ok('failures')
  assert.deepEqual(
    failures.map((f: { id: number; state: string }) => [f.id, f.state]),
    [[failure, 'new']],
  )
  assert.equal((await ana.ok('failures', { failure })).reports[0].id, id)
  const kept = await ana.ok('failures', { report: id })
  assert.equal(kept.account, 'Lia Nova')
  // Never the image itself: what a tool answers goes into a prompt.
  assert.equal(kept.image, true)
  assert.equal(
    (await ana.error('failures', { failure, report: id })).error.code,
    'invalid_usage',
  )
  // Without the app there is no debrid to ask.
  const link = { action: 'open', report: id, key: 'a'.repeat(64) }
  assert.equal(
    (await ana.error('failure_link', link)).error.code,
    'invalid_usage',
  )
})
