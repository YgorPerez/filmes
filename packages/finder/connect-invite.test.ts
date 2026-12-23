import assert from 'node:assert/strict'
import { test } from 'node:test'
import { connectInvite } from './connect-invite.ts'

/** The page's code, over a TV and a clock the test runs. */
function page() {
  let asked = 0
  let shown: string | undefined
  let expire: (() => void) | undefined
  const invite = connectInvite({
    ask: () => void (asked += 1),
    show: (next) => void (shown = next?.code),
    later: (run) => {
      expire = run
      return () => (expire = undefined)
    },
  })
  return {
    ...invite,
    answer: (code: string) =>
      invite.receive({ type: 'invite', code, qr: 'data:', expiresIn: 300 }),
    asked: () => asked,
    shown: () => shown,
    expire: () => expire?.(),
    waiting: () => expire !== undefined,
  }
}
const teo = { id: 'p1', name: 'Celular de Teo', connected: true }

void test('the QR stays as it is while phones come and go, until its own code is spent', () => {
  const { receive, answer, asked, shown } = page()
  receive({ type: 'opened', remotes: [] })
  assert.equal(asked(), 1)
  answer('ABCDEFGH')
  receive({ type: 'remotes', remotes: [teo] })
  receive({ type: 'remotes', remotes: [{ ...teo, connected: false }] })
  receive({ type: 'claimed', code: 'HGFEDCBA', name: teo.name })
  assert.equal(shown(), 'ABCDEFGH')
  assert.equal(asked(), 1)
  receive({ type: 'claimed', code: 'ABCDEFGH', name: teo.name })
  assert.equal(asked(), 2)
  answer('HGFEDCBA')
  assert.equal(shown(), 'HGFEDCBA')
})

void test('a code that expired is asked again, and none is shown with the TV disconnected', () => {
  const { receive, answer, asked, shown, expire, waiting, stop } = page()
  receive({ type: 'opened', remotes: [] })
  answer('ABCDEFGH')
  expire()
  assert.equal(asked(), 2)
  receive({ type: 'closed' })
  assert.equal(shown(), undefined)
  assert.equal(waiting(), false)
  answer('HGFEDCBA')
  stop()
  assert.equal(waiting(), false)
})
