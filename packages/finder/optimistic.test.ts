import { test } from 'node:test'
import assert from 'node:assert/strict'
import { optimisticWrites } from './optimistic.ts'

/** A server that answers when the test says so. */
function server() {
  const waiting: { answer: (state: string) => void; fail: () => void }[] = []
  const sent: string[] = []
  return {
    sent,
    send: (name: string) => () => {
      sent.push(name)
      return new Promise<string>((answer, reject) =>
        waiting.push({ answer, fail: () => reject(new Error('no network')) }),
      )
    },
    /** The write on its way, once it was sent. */
    next: async () => {
      while (!waiting.length) await Promise.resolve()
      return waiting.shift()!
    },
  }
}

function screen() {
  const shown: Record<string, string> = {}
  const write = optimisticWrites<string>((key, state) => {
    shown[key] = state
  })
  return { shown, write }
}

void test('what she picked shows before the server answers', async () => {
  const { shown, write } = screen()
  const { send, next } = server()
  const written = write('a', 'none', '8', send('8'))
  assert.equal(shown.a, '8')
  ;(await next()).answer('8')
  assert.deepEqual(await written, { saved: true, passed: false, sure: '8' })
  assert.equal(shown.a, '8')
})

void test('a write the server did not take puts the old state back', async () => {
  const { shown, write } = screen()
  const { send, next } = server()
  const written = write('a', '6', '8', send('8'))
  ;(await next()).fail()
  assert.deepEqual(await written, { saved: false, passed: false, sure: '6' })
  assert.equal(shown.a, '6')
})

void test('two writes of a title go in order, and only the last one ends on the screen', async () => {
  const { shown, write } = screen()
  const { send, sent, next } = server()
  const first = write('a', 'none', '6', send('6'))
  const second = write('a', '6', '8', send('8'))
  assert.equal(shown.a, '8')
  const one = await next()
  assert.deepEqual(sent, ['6'])
  one.answer('6')
  assert.equal((await first).passed, true)
  assert.equal(shown.a, '8')
  ;(await next()).fail()
  // The first one was saved: that is what the server has.
  assert.deepEqual(await second, { saved: false, passed: false, sure: '6' })
  assert.equal(shown.a, '6')
})

void test('a title does not wait for another', async () => {
  const { write } = screen()
  const { send, sent, next } = server()
  void write('a', 'none', '6', send('a'))
  void write('b', 'none', '8', send('b'))
  await next()
  await next()
  assert.deepEqual(sent, ['a', 'b'])
})
