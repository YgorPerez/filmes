import { expect, test } from 'vite-plus/test'
import { useFixture } from '../../engine/test/fixture.ts'
import { addWatchOrder } from '../../engine/test/make-anime.ts'
import { connect } from './connect.ts'

test('watch_order marks what the connected viewer has seen', async () => {
  const fixture = useFixture()
  addWatchOrder(fixture)
  const { ok } = await connect(fixture, 'teo')
  await ok('record_seen', { person: 'teo', films: [{ film: 'tt9016501' }] })
  const result = await ok('watch_order', { id: 'tt9016503' })
  expect(result.watchOrder).toMatchObject([
    { id: 'tt9016501', seen: true },
    { id: 'tt9016502', role: 'main', next: true },
    { id: 'tt9016503', next: false },
    { id: 'tt9016504', next: false },
  ])
})
