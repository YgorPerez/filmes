import assert from 'node:assert/strict'
import { test } from 'node:test'
import { secretShown, showSecret, tellSecrets } from './secret-on-screen.ts'

// What the native side hears of the password and the link on the screen
// (#3206): it keeps them out of Android's pictures of the app.

void test('the native side hears each secret as it comes and goes, and what was already there', () => {
  const told: object[] = []
  const hidePassword = showSecret('password')
  const stop = tellSecrets((secrets) => told.push(secrets))
  assert.deepEqual(told, [{ password: true, link: false }])
  const hideLink = showSecret('link')
  const hideAnother = showSecret('link')
  hidePassword()
  hideLink()
  assert.equal(secretShown(), true)
  assert.deepEqual(told.at(-1), { password: false, link: true })
  hideAnother()
  assert.equal(secretShown(), false)
  assert.deepEqual(told.at(-1), { password: false, link: false })
  stop()
  const count = told.length
  showSecret('link')()
  assert.equal(told.length, count)
})
