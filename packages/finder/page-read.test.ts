import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { readPage } from './page-read.ts'

const failure = (code: string) => Object.assign(new Error(code), { code })
const failed = (error: unknown) =>
  error instanceof Object && 'code' in error && error.code === 'offline'
const settle = () => new Promise((done) => setImmediate(done))
const clock = (t: TestContext) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  return (ms: number) => t.mock.timers.tick(ms)
}

/** A page whose answers the test gives, one for each time it is asked. */
function server() {
  const asked: {
    resolve: (page: string) => void
    reject: (error: Error) => void
  }[] = []
  return {
    asked,
    read: () =>
      new Promise<string>((resolve, reject) => {
        asked.push({ resolve, reject })
      }),
  }
}

void test('a page that is a little slow simply opens, asked once', async (t) => {
  const pass = clock(t)
  const { asked, read } = server()
  const page = readPage(read, failed)
  pass(9999)
  asked[0]!.resolve('page')
  assert.equal(await page, 'page')
  assert.equal(asked.length, 1)
})

void test('one that only is slow ends at 10 s, never asked twice', async (t) => {
  const pass = clock(t)
  const { asked, read } = server()
  const page = readPage(read, failed)
  pass(10_000)
  await assert.rejects(page, { code: 'timeout' })
  // Its failure comes too late to ask again.
  asked[0]!.reject(failure('offline'))
  await settle()
  assert.equal(asked.length, 1)
})

void test('one that fails is asked once more, inside the same 10 s', async (t) => {
  const pass = clock(t)
  const { asked, read } = server()
  const page = readPage(read, failed)
  pass(6000)
  asked[0]!.reject(failure('offline'))
  await settle()
  assert.equal(asked.length, 2)
  pass(4000)
  await assert.rejects(page, { code: 'timeout' })

  const second = server()
  const other = readPage(second.read, failed)
  second.asked[0]!.reject(failure('offline'))
  await settle()
  second.asked[1]!.resolve('page')
  assert.equal(await other, 'page')
})

void test('a second failure ends it, and a refusal is not asked again', async () => {
  let asked = 0
  const refuse = (code: string) => () => {
    asked++
    return Promise.reject(failure(code))
  }
  await assert.rejects(readPage(refuse('offline'), failed), { code: 'offline' })
  assert.equal(asked, 2)
  await assert.rejects(readPage(refuse('pair'), failed), { code: 'pair' })
  assert.equal(asked, 3)
})
