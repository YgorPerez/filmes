// A child's age on her Pessoa (#1116): `person view` shows it, and
// `recommend` turns the child Restrição on by itself for the youngest
// child among the Presentes; `child: false` turns it off for the night.
import assert from 'node:assert/strict'
import { test } from 'vite-plus/test'
import { childBirthYearSet } from '@filmes/engine'
import { useFixture } from '../../engine/test/fixture.ts'
import { connect } from './connect.ts'

test('person shows the age, and recommend applies it', async () => {
  const fixture = useFixture()
  await fixture.ok(childBirthYearSet({ person: 'teo', birthYear: 2016 }))
  const c = await connect(fixture)

  const view = await c.ok('person', { action: 'view', person: 'teo' })
  assert.equal(view.birthYear, 2016)
  assert.equal(view.childAge, 9)

  const auto = await c.ok('recommend', { attendees: ['dono', 'teo'], count: 3 })
  assert.equal(auto.constraints.child.age, 9)
  assert.ok(auto.constraints.child.removed > 0)

  const off = await c.ok('recommend', {
    attendees: ['dono', 'teo'],
    count: 3,
    child: false,
    request: 'hoje sem limite',
  })
  assert.equal(off.constraints.child.off, true)
})
