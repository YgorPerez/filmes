import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BROWSER_WORDS, connectCode, remoteLink } from './remote-link.ts'

const iara = { household: 'casa-do-bruno', person: 'iara' }
const tv = { id: 'aabbccdd', name: 'TV da sala' }

/** The link over a wire that records, with a clock the test runs. */
function phone(words?: typeof BROWSER_WORDS) {
  const wire: object[] = []
  let timer: { run: () => void; ms: number } | undefined
  const link = remoteLink(
    {
      open: (hello) => void wire.push({ open: hello }),
      send: (message) => void wire.push(message),
      close: () => void wire.push({ closed: true }),
    },
    (run, ms) => {
      timer = { run, ms }
      return () => (timer = undefined)
    },
    words,
  )
  return {
    link,
    /** What was said since the last look. */
    said: () => wire.splice(0),
    waits: () => timer?.ms,
    later: () => {
      const { run } = timer!
      timer = undefined
      run()
    },
  }
}

void test('it follows the open TVs and takes the one she picks', () => {
  const { link, said } = phone()
  link.follow(iara)
  assert.deepEqual(said(), [{ open: { type: 'watch', ...iara } }])
  link.receive({ type: 'tvs', tvs: [tv] })
  assert.partialDeepStrictEqual(link.state(), { tvs: [tv] })
  link.control(tv.id)
  assert.deepEqual(said(), [{ type: 'control', id: tv.id }])
  link.receive({ type: 'connected', tv: tv.id, name: tv.name })
  link.receive({ type: 'ready', nonce: 'n' })
  assert.partialDeepStrictEqual(link.state(), {
    tvs: [tv],
    tv,
    frame: { type: 'ready', nonce: 'n' },
  })
})

void test('a code read before her profile is open connects once it is', () => {
  const { link, said } = phone()
  link.claim('ABCDEFGH')
  assert.deepEqual(said(), [])
  link.follow(iara)
  assert.deepEqual(said(), [
    { open: { type: 'claim', ...iara, code: 'ABCDEFGH' } },
  ])
  link.receive({ type: 'connected', tv: tv.id, name: tv.name })
  assert.deepEqual(link.state().tv, tv)
  // The code is spent: another connection only watches.
  link.receive({ type: 'closed' })
  link.resume()
  assert.deepEqual(said(), [{ open: { type: 'watch', ...iara } }])
})

void test('each refusal says what to do, and no try is repeated', () => {
  const { link, said } = phone()
  link.follow(iara)
  link.receive({ type: 'tvs', tvs: [] })
  said()
  for (const [reason, words] of [
    ['used', /já foi usado/],
    ['expired', /venceu/],
    ['household', /outra Casa/],
    ['invalid', /não reconhecido/],
  ] as const) {
    link.claim('ABCDEFGH')
    assert.deepEqual(said(), [{ type: 'claim', ...iara, code: 'ABCDEFGH' }])
    assert.equal(link.state().notice, undefined)
    link.receive({ type: 'refused', reason })
    assert.match(link.state().notice!, words)
  }
  link.receive({ type: 'closed' })
  link.resume()
  assert.deepEqual(said(), [{ open: { type: 'watch', ...iara } }])
})

void test('it takes the TV again when the TV comes back, with no scan', () => {
  const { link, said } = phone()
  link.follow(iara)
  link.receive({ type: 'connected', tv: tv.id, name: tv.name })
  link.receive({ type: 'tvs', tvs: [] })
  assert.equal(link.state().tv, undefined)
  said()
  link.receive({ type: 'tvs', tvs: [tv] })
  assert.deepEqual(said(), [{ type: 'control', id: tv.id }])
})

void test('it takes the TV again when the server comes back, waiting longer each time', () => {
  const { link, said, waits, later } = phone()
  link.follow(iara)
  link.receive({ type: 'connected', tv: tv.id, name: tv.name })
  said()
  for (const ms of [3000, 6000, 12_000, 24_000, 48_000, 60_000, 60_000]) {
    link.receive({ type: 'closed' })
    assert.equal(waits(), ms)
    later()
  }
  link.receive({ type: 'tvs', tvs: [tv] })
  assert.deepEqual(said().at(-1), { type: 'control', id: tv.id })
  link.receive({ type: 'closed' })
  assert.equal(waits(), 3000)
})

void test('while the TV it controls is away it says so, and asks for no code', () => {
  const { link, later } = phone()
  link.follow(iara)
  link.receive({ type: 'connected', tv: tv.id, name: tv.name })
  assert.equal(link.state().lost, undefined)
  // The server fell, then the TV is not back yet.
  link.receive({ type: 'closed' })
  assert.deepEqual(link.state().lost, tv)
  later()
  link.receive({ type: 'closed' })
  assert.deepEqual(link.state().lost, tv)
  later()
  link.receive({ type: 'tvs', tvs: [] })
  assert.deepEqual(link.state().lost, tv)
  link.receive({ type: 'tvs', tvs: [tv] })
  link.receive({ type: 'connected', tv: tv.id, name: tv.name })
  assert.equal(link.state().lost, undefined)
  // The TV closed Finder.
  link.receive({ type: 'tvs', tvs: [] })
  assert.deepEqual(link.state().lost, tv)
  // The TV forgot it: only a code brings it back.
  link.receive({ type: 'closed', forgotten: true })
  assert.equal(link.state().lost, undefined)
})

void test('a TV she stopped controlling is not waited for', () => {
  const { link } = phone()
  link.follow(iara)
  link.receive({ type: 'connected', tv: tv.id, name: tv.name })
  link.receive({ type: 'closed' })
  link.release()
  assert.equal(link.state().lost, undefined)
  link.receive({ type: 'tvs', tvs: [] })
  assert.equal(link.state().lost, undefined)
})

void test('the TV in control takes the name the list gives it', () => {
  const { link } = phone()
  link.follow(iara)
  link.receive({ type: 'connected', tv: tv.id, name: tv.name })
  link.receive({ type: 'tvs', tvs: [{ ...tv, name: 'TV da sala · CCDD' }] })
  assert.equal(link.state().tv?.name, 'TV da sala · CCDD')
})

void test('a removed phone says so and does not take the TV again', () => {
  const { link, said, later } = phone()
  link.follow(iara)
  link.receive({ type: 'connected', tv: tv.id, name: tv.name })
  link.receive({ type: 'closed', forgotten: true })
  assert.match(link.state().notice!, /removeu este celular/)
  later()
  said()
  link.receive({ type: 'tvs', tvs: [] })
  link.receive({ type: 'tvs', tvs: [tv] })
  assert.deepEqual(said(), [])
})

void test('a phone without access to the Casa stops asking', () => {
  const { link, waits } = phone()
  link.follow(iara)
  link.receive({ type: 'closed', revoked: true })
  assert.equal(waits(), undefined)
  assert.match(link.state().notice!, /acesso à Casa/)
})

void test('leaving the screen ends an idle connection, and never one in control', () => {
  const { link, said } = phone()
  link.follow(iara)
  link.receive({ type: 'tvs', tvs: [tv] })
  said()
  link.pause()
  assert.deepEqual(said(), [{ closed: true }])
  link.resume()
  assert.deepEqual(said(), [{ open: { type: 'watch', ...iara } }])
  link.receive({ type: 'connected', tv: tv.id, name: tv.name })
  link.pause()
  link.resume()
  assert.deepEqual(said(), [])
})

void test('she stops controlling and stays remembered', () => {
  const { link, said } = phone()
  link.follow(iara)
  link.receive({ type: 'tvs', tvs: [tv] })
  link.receive({ type: 'connected', tv: tv.id, name: tv.name })
  said()
  link.release()
  // The TV hears that she left, which a connection that falls does not say.
  assert.deepEqual(said(), [{ type: 'release' }])
  link.receive({ type: 'tvs', tvs: [tv] })
  assert.equal(link.state().tv, undefined)
  assert.deepEqual(link.state().tvs, [tv])
  assert.deepEqual(said(), [])
})

void test('a typed code takes any case, spaces and hyphens', () => {
  assert.equal(connectCode('abcd efgh'), 'ABCDEFGH')
  assert.equal(connectCode('ABCD-EFGH'), 'ABCDEFGH')
  assert.equal(connectCode('ABCDEFG'), undefined)
  // I and O are in no code.
  assert.equal(connectCode('ABCDEFGO'), undefined)
})

void test('a browser speaks of itself, and leaves the TV to the tab that took it', () => {
  const { link, said, waits, later } = phone(BROWSER_WORDS)
  link.follow(iara)
  link.receive({ type: 'connected', tv: tv.id, name: tv.name })
  said()
  link.receive({ type: 'closed', taken: true })
  assert.match(link.state().notice!, /outra aba/i)
  assert.equal(waits(), 3000)
  later()
  assert.deepEqual(said(), [{ open: { type: 'watch', ...iara } }])
  link.receive({ type: 'tvs', tvs: [tv] })
  // Two tabs that took it from each other would never stop.
  assert.deepEqual(said(), [])
  link.receive({ type: 'closed', forgotten: true })
  assert.match(link.state().notice!, /navegador/)
  link.receive({ type: 'closed', revoked: true })
  assert.match(link.state().notice!, /navegador/)
  link.receive({ type: 'refused', reason: 'household' })
  assert.doesNotMatch(link.state().notice!, /celular/)
})
