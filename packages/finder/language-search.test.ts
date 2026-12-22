import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  ASK_MS,
  type LanguageOffer,
  ROUNDS_MS,
  searchLanguage,
} from './language-search.ts'

/** A search whose clock and rounds the test moves. */
function searching(automatic: boolean) {
  const due = new Map<number, { run: () => void; at: number }>()
  let now = 0
  let id = 0
  const shown: (LanguageOffer<string> | undefined)[] = []
  const closed: string[] = []
  const rounds: {
    at: number
    signal: AbortSignal
    answer: (found?: string) => void
  }[] = []
  const search = searchLanguage<string>({
    automatic,
    round: (signal) =>
      new Promise((answer) => rounds.push({ at: now, signal, answer })),
    show: (offer) => shown.push(offer),
    close: (found) => closed.push(found),
    timers: {
      setTimeout: (run, ms) => {
        due.set(++id, { run, at: now + ms })
        return id
      },
      clearTimeout: (handle) => void due.delete(handle as number),
    },
  })
  return {
    search,
    shown,
    closed,
    rounds,
    async advance(to: number) {
      now = to
      for (const [key, { run, at }] of due)
        if (at <= now) {
          due.delete(key)
          run()
        }
      await settled()
    },
    async answer(found?: string) {
      rounds.at(-1)!.answer(found)
      await settled()
    },
  }
}
const settled = () => new Promise<void>((done) => setImmediate(done))

void test('On Wi-Fi three rounds run in fifteen minutes, and then no more', async () => {
  const play = searching(true)
  for (const [i, at] of ROUNDS_MS.entries()) {
    await play.advance(at - 1)
    assert.equal(play.rounds.length, i)
    await play.advance(at)
    assert.equal(play.rounds.length, i + 1)
    await play.answer()
  }
  await play.advance(60 * 60_000)
  assert.equal(play.rounds.length, 3)
  assert.equal(ROUNDS_MS.at(-1), 15 * 60_000)
  assert.deepEqual(play.shown, [])
})

void test('A file that opened is offered, and taking it closes nothing', async () => {
  const play = searching(true)
  await play.advance(ROUNDS_MS[0])
  await play.answer('german')
  assert.deepEqual(play.shown, [{ status: 'ready', found: 'german' }])
  await play.advance(60 * 60_000)
  assert.equal(play.rounds.length, 1)
  assert.equal(play.search.take(), 'german')
  play.search.stop()
  assert.deepEqual(play.closed, [])
  assert.equal(play.shown.at(-1), undefined)
})

void test('Declining closes the file and ends the search', async () => {
  const play = searching(true)
  await play.advance(ROUNDS_MS[0])
  await play.answer('german')
  play.search.stop()
  assert.deepEqual(play.closed, ['german'])
  await play.advance(60 * 60_000)
  assert.equal(play.rounds.length, 1)
})

void test('Leaving in the middle of a round cancels it and closes a late file', async () => {
  const play = searching(true)
  await play.advance(ROUNDS_MS[0])
  play.search.stop()
  assert.equal(play.rounds[0].signal.aborted, true)
  await play.answer('late')
  assert.deepEqual(play.closed, ['late'])
  assert.deepEqual(play.shown, [undefined])
})

void test('Off Wi-Fi nothing runs until she asks, and then one round does', async () => {
  const play = searching(false)
  assert.deepEqual(play.shown, [{ status: 'ask' }])
  play.search.ask()
  play.search.ask()
  assert.equal(play.rounds.length, 1)
  assert.deepEqual(play.shown.at(-1), { status: 'searching' })
  await play.answer()
  assert.deepEqual(play.shown.at(-1), { status: 'none' })
  await play.advance(ASK_MS)
  assert.equal(play.shown.at(-1), undefined)
  await play.advance(60 * 60_000)
  assert.equal(play.rounds.length, 1)
})

void test('Off Wi-Fi the question leaves by itself', async () => {
  const play = searching(false)
  await play.advance(ASK_MS)
  assert.equal(play.shown.at(-1), undefined)
  assert.equal(play.rounds.length, 0)
})
