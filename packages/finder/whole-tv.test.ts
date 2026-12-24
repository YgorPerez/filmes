import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { RemoteInput, RemoteKey } from './live.ts'
import { remoteLink } from './remote-link.ts'
import { tvPath, tvRoute } from './tv-path.ts'
import { googleCode, wholeTv, wholeTvNote } from './whole-tv.ts'

const SALA = { id: 'sala', name: 'TV da sala' }
const QUARTO = { id: 'quarto', name: 'TV do quarto' }

/** The phone's two connections and the remote over them, as the app joins
 * them, with every frame that leaves. */
function phone() {
  const finder: object[] = []
  const google: object[] = []
  let missed = 0
  let held: (() => void) | undefined
  const link = remoteLink(
    {
      open: () => undefined,
      send: (frame) => void finder.push(frame),
      close: () => undefined,
    },
    () => () => undefined,
  )
  const whole = wholeTv(
    (action, body) => void google.push({ action, ...body }),
    () => missed++,
  )
  const send = tvRoute({
    path: () => tvPath(link.state(), whole.state()),
    finder: link.send,
    google: whole.press,
    repeat: (run) => {
      held = run
      return () => (held = undefined)
    },
    lost: () => missed++,
  })
  const follow = () => {
    const { tv, lost } = link.state()
    whole.follow((tv ?? lost)?.id)
  }
  link.subscribe(follow)
  link.follow({ household: 'casa', person: 'iara' })
  whole.receive({ type: 'setups', tvs: [SALA] })
  const take = <T>(list: T[]) => list.splice(0)
  return {
    link,
    whole,
    send,
    repeats: () => held?.(),
    finder: () => take(finder),
    google: () => take(google),
    missed: () => {
      const count = missed
      missed = 0
      return count
    },
    opens() {
      link.receive({ type: 'tvs', tvs: [SALA] })
      if (link.state().tv === undefined)
        link.receive({ type: 'connected', tv: SALA.id, name: SALA.name })
    },
    closes: () => link.receive({ type: 'tvs', tvs: [] }),
    ready: () =>
      whole.receive({ type: 'state', tv: SALA.id, state: 'ready', on: true }),
  }
}
const key = (name: RemoteKey, action: 'down' | 'up'): RemoteInput => ({
  type: 'key',
  key: name,
  action,
})
const pressed = (name: string) => ({ action: 'key', key: name })

void test('Finder has the keys while it is open on the TV, and Google outside it', () => {
  const app = phone()
  app.opens()
  app.ready()
  assert.deepEqual(app.google(), [{ action: 'open', tv: 'sala' }])
  app.finder()
  app.send(key('ok', 'down'))
  app.send(key('ok', 'up'))
  assert.deepEqual(app.finder(), [key('ok', 'down'), key('ok', 'up')])
  assert.deepEqual(app.google(), [])

  app.closes()
  app.send(key('ok', 'down'))
  app.send(key('ok', 'up'))
  app.send({ type: 'volume', do: 'mute' })
  assert.deepEqual(app.google(), [pressed('ok'), pressed('volume-mute')])
  assert.deepEqual(app.finder(), [])

  app.opens()
  app.finder()
  app.send(key('home', 'down'))
  app.send(key('home', 'up'))
  assert.deepEqual(app.finder(), [key('home', 'down'), key('home', 'up')])
  assert.deepEqual(app.google(), [])
  assert.equal(app.missed(), 0)
})

void test('a key held while Finder closes does not go on by the other way', () => {
  const app = phone()
  app.opens()
  app.ready()
  app.finder()
  app.google()
  app.send(key('down', 'down'))
  app.closes()
  app.send(key('down', 'down'))
  app.send(key('down', 'up'))
  assert.deepEqual(app.finder(), [key('down', 'down')])
  assert.deepEqual(app.google(), [])
})

void test('a key held while Finder opens stops there', () => {
  const app = phone()
  app.opens()
  app.ready()
  app.closes()
  app.google()
  app.finder()
  app.send(key('right', 'down'))
  app.repeats()
  app.send(key('right', 'down'))
  assert.deepEqual(app.google(), [pressed('right'), pressed('right')])
  app.opens()
  app.finder()
  app.repeats()
  app.repeats()
  app.send(key('right', 'down'))
  app.send(key('right', 'up'))
  assert.deepEqual(app.google(), [])
  assert.deepEqual(app.finder(), [])
})

void test('outside Finder only an arrow repeats', () => {
  const app = phone()
  app.opens()
  app.ready()
  app.closes()
  app.google()
  app.send(key('back', 'down'))
  app.repeats()
  app.send(key('back', 'down'))
  app.send(key('back', 'up'))
  assert.deepEqual(app.google(), [pressed('back')])
})

void test('a key with no way to the TV is told, not lost', () => {
  const app = phone()
  app.opens()
  app.closes()
  app.finder()
  app.google()
  app.send(key('up', 'down'))
  app.send(key('up', 'down'))
  app.send(key('up', 'up'))
  assert.equal(app.missed(), 1)
  app.whole.receive({ type: 'state', tv: SALA.id, state: 'away' })
  app.send({ type: 'volume', do: 'up' })
  assert.equal(app.missed(), 1)
  app.whole.receive({ type: 'lost' })
  assert.equal(app.missed(), 1)
  assert.deepEqual([...app.finder(), ...app.google()], [])
})

void test('another TV never takes the keys of the one that left', () => {
  const app = phone()
  app.opens()
  app.ready()
  app.link.receive({ type: 'connected', tv: QUARTO.id, name: QUARTO.name })
  app.closes()
  assert.deepEqual(app.google(), [
    { action: 'open', tv: 'sala' },
    { action: 'close' },
  ])
  assert.equal(tvPath(app.link.state(), app.whole.state()), undefined)
})

void test('a TV that is set up is chosen with Finder closed, and Finder takes it when it opens', () => {
  const app = phone()
  app.closes()
  app.link.expect(SALA)
  assert.deepEqual(app.google(), [{ action: 'open', tv: 'sala' }])
  app.ready()
  app.send(key('up', 'down'))
  app.send(key('up', 'up'))
  assert.deepEqual(app.google(), [pressed('up')])
  app.link.receive({ type: 'tvs', tvs: [SALA] })
  assert.deepEqual(app.finder(), [{ type: 'control', id: 'sala' }])
  app.link.receive({ type: 'connected', tv: SALA.id, name: SALA.name })
  assert.equal(tvPath(app.link.state(), app.whole.state()), 'finder')
})

void test('the setup asks for the code once and connects with what it left', () => {
  const app = phone()
  app.whole.receive({ type: 'setups', tvs: [] })
  app.opens()
  assert.deepEqual(app.google(), [])
  app.whole.start(SALA)
  app.whole.receive({ type: 'nearby', tvs: ['Smart TV Pro'] })
  assert.deepEqual(app.whole.state().setup, {
    tv: SALA,
    step: 'search',
    nearby: ['Smart TV Pro'],
  })
  app.whole.choose('Smart TV Pro')
  assert.equal(app.whole.state().setup?.step, 'asking')
  app.whole.receive({ type: 'setup', step: 'code' })
  app.whole.code('A1B2C3')
  app.whole.receive({ type: 'setup', step: 'wrong' })
  assert.equal(app.whole.state().setup?.step, 'wrong')
  assert.ok(!JSON.stringify(app.whole.state()).includes('A1B2C3'))
  app.whole.code('A1B2C4')
  app.google()
  app.whole.receive({ type: 'setups', tvs: [SALA] })
  app.whole.receive({ type: 'setup', step: 'done' })
  assert.equal(app.whole.state().setup, undefined)
  assert.equal(app.whole.state().state, 'connecting')
  assert.deepEqual(app.google(), [{ action: 'open', tv: 'sala' }])
})

void test('removing the TV lets go of it', () => {
  const app = phone()
  app.opens()
  app.ready()
  app.closes()
  app.google()
  app.whole.forget(SALA.id)
  app.whole.receive({ type: 'setups', tvs: [] })
  assert.deepEqual(app.google(), [
    { action: 'forget', tv: 'sala' },
    { action: 'close' },
  ])
  assert.equal(tvPath(app.link.state(), app.whole.state()), undefined)
})

void test('the remote says why it does not reach the TV and what still works', () => {
  for (const state of ['away', 'no-wifi', 'unpaired', 'changed'] as const)
    assert.match(wholeTvNote({ state }).text, /Com o Finder aberto na TV/)
  assert.equal(wholeTvNote({ state: 'unpaired' }).again, true)
  assert.equal(wholeTvNote({ state: 'away' }).again, false)
  assert.match(wholeTvNote({ state: 'ready', on: true }).text, /fora do Finder/)
  assert.match(wholeTvNote({ state: 'ready', on: false }).text, /desligada/)
})

void test("Google's code is six characters of 0 to 9 and A to F", () => {
  assert.equal(googleCode(' a1 b2-c3 '), 'A1B2C3')
  assert.equal(googleCode('A1B2C'), undefined)
  assert.equal(googleCode('A1B2CG'), undefined)
})
