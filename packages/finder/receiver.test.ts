import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { TvReply } from './live.ts'
import { receiver } from './receiver.ts'

const HERE = { type: 'screen', at: 'app' }
const ASK = { type: 'invite' }
const phone = { id: 'aabb', name: 'Celular de Iara', connected: true }
const invite = (code: string): TvReply => ({
  type: 'invite',
  code,
  url: 'https://finder.example/controle?codigo=' + code,
  qrSvg: '<svg/>',
  expiresIn: 300,
})

function tv() {
  let now = 1000
  const it = receiver('casa-do-bruno', () => now)
  return { ...it, pass: (ms: number) => void (now += ms) }
}
function opened() {
  const it = tv()
  it.receive({ type: 'opened', id: 'cc', remotes: [] })
  it.receive(invite('ABCDEFGH'))
  return it
}

void test('it opens saying what it does, and asks for the code of Conectar celular', () => {
  const it = tv()
  assert.deepEqual(it.hello(), {
    type: 'open',
    household: 'casa-do-bruno',
    accepts: [],
  })
  assert.equal(it.state().open, false)
  assert.deepEqual(it.receive({ type: 'opened', id: 'cc', remotes: [phone] }), [
    HERE,
    ASK,
  ])
  assert.deepEqual(it.receive(invite('ABCDEFGH')), [])
  assert.deepEqual(it.state(), {
    open: true,
    remotes: [phone],
    invite: { code: 'ABCDEFGH', qrSvg: '<svg/>' },
  })
})

void test('a code that was spent gives place to another, and one of before does not', () => {
  const it = opened()
  const spent = (code: string) =>
    it.receive({ type: 'claimed', code, name: phone.name })
  assert.deepEqual(spent('JKLMNPQR'), [])
  assert.deepEqual(spent('ABCDEFGH'), [ASK])
  it.receive({ type: 'remotes', remotes: [phone] })
  it.receive(invite('JKLMNPQR'))
  assert.equal(it.state().invite?.code, 'JKLMNPQR')
  assert.deepEqual(it.state().remotes, [phone])
})

void test('a code that ran out is changed, once, at the next beat', () => {
  const it = opened()
  it.pass(299_000)
  assert.deepEqual(it.beat(), [HERE])
  it.pass(1000)
  assert.deepEqual(it.beat(), [ASK])
  assert.deepEqual(it.beat(), [HERE])
})

void test('a connection that answers nothing is taken as gone, and one that has nothing to answer is not', () => {
  const it = opened()
  it.pass(250_000)
  assert.equal(it.silent(), false)
  it.pass(50_000)
  it.beat()
  it.pass(19_000)
  assert.equal(it.silent(), false)
  it.pass(1000)
  assert.equal(it.silent(), true)
  it.closed()
  assert.equal(it.silent(), false)
  assert.equal(it.state().open, false)
  assert.equal(it.state().invite, undefined)
})

void test('a title is declined while there is no player, so the phone does not wait', () => {
  const title: TvReply = {
    type: 'title',
    film: 'tt9000403',
    chooser: 'iara',
    controller: 'aabb',
  }
  assert.deepEqual(opened().receive(title), [
    { type: 'title', controller: 'aabb', answer: 'declined' },
  ])
})

void test('what it does not know is left alone', () => {
  assert.deepEqual(opened().receive({ type: 'text', value: '0042' }), [])
})
