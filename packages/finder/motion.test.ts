import assert from 'node:assert/strict'
import test from 'node:test'
import { motionPreference } from './motion.ts'

void test('autoplay waits for a fresh answer on resume and live changes beat pending reads', async () => {
  const answers: ((reduced: boolean) => void)[] = []
  const events: boolean[] = []
  const motion = motionPreference(
    () => new Promise<boolean>((resolve) => answers.push(resolve)),
    (still) => events.push(still),
  )
  motion.active(true)
  answers[0]!(false)
  await Promise.resolve()
  assert.equal(events.at(-1), false)
  motion.changed(true)
  assert.equal(events.at(-1), true)
  motion.changed(false)
  motion.active(false)
  motion.changed(false)
  motion.active(true)
  assert.equal(events.at(-1), true)
  motion.active(false)
  motion.active(true)
  answers[1]!(false)
  await Promise.resolve()
  assert.equal(events.at(-1), true)
  motion.changed(true)
  answers[2]!(false)
  await Promise.resolve()
  assert.equal(events.at(-1), true)
  motion.changed(false)
  assert.equal(events.at(-1), false)
})
