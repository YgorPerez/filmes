import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import {
  AnotherSubtitle,
  type AnotherFound,
  type AnotherQuestion,
  type KnownTimes,
} from './another-subtitle.ts'

const id = (letter: string) => letter.repeat(32)
const other = {
  answer: 'another',
  subtitle: id('b'),
  url: `/api/legendas/${id('d')}.vtt`,
  sure: false,
}
const none = { answer: 'none' }

/** A film whose subtitle has no time, and a server that says `says`. */
function film(says: () => { status: number; body?: unknown }) {
  const asked: AnotherQuestion[] = []
  const changes: AnotherFound[] = []
  let helpless = 0
  const now: {
    timed: boolean
    picked: boolean
    others: string[]
    known: KnownTimes
  } = {
    timed: false,
    picked: false,
    others: [id('b'), id('c')],
    known: { references: [{ starts: [1, 2], whole: true }] },
  }
  const watch = new AnotherSubtitle({
    now: () => (now.timed ? undefined : now),
    ask: (question) => {
      asked.push(question)
      return Promise.resolve(says())
    },
    change: (found) => changes.push(found),
    helpless: () => helpless++,
  })
  let at = 0
  return {
    watch,
    now,
    asked,
    changes,
    told: () => helpless,
    jump: (to: number) => {
      at = to
    },
    /** The film plays for so long, a position a second. */
    plays: async (seconds: number) => {
      for (let i = 0; i < seconds; i++) {
        watch.reaches(at++)
        await Promise.resolve()
        await Promise.resolve()
      }
    },
  }
}

void test('after two minutes of film the others of the language are asked about, once while no more is known', async () => {
  const { watch, asked, plays, told, now } = film(() => ({
    status: 200,
    body: none,
  }))
  watch.begin(id('a'))
  await plays(119)
  assert.equal(asked.length, 0)
  await plays(300)
  assert.deepEqual(asked, [
    {
      subtitle: id('a'),
      others: [id('b'), id('c')],
      references: [{ starts: [1, 2], whole: true }],
    },
  ])
  assert.equal(told(), 1)
  // More is known: it goes on trying, and she is not told again.
  now.known = { references: [{ starts: [1, 2, 3], whole: true }] }
  await plays(120)
  assert.equal(asked.length, 2)
  assert.equal(told(), 1)
})

void test('a jump, or a film that stands still, is no film played', async () => {
  const { watch, asked, plays, jump } = film(() => ({
    status: 200,
    body: none,
  }))
  watch.begin(id('a'))
  await plays(60)
  jump(3000)
  await plays(50)
  for (let i = 0; i < 500; i++) watch.reaches(3049)
  assert.equal(asked.length, 0)
  await plays(20)
  assert.equal(asked.length, 1)
})

void test('one with its time is left alone', async () => {
  const { watch, asked, plays, told, now } = film(() => ({
    status: 200,
    body: other,
  }))
  now.timed = true
  watch.begin(id('a'))
  await plays(400)
  assert.equal(asked.length, 0)
  assert.equal(told(), 0)
})

void test('it does not go round: one that was on does not come back', async () => {
  let says: object = other
  const { watch, asked, plays, changes, told } = film(() => ({
    status: 200,
    body: says,
  }))
  watch.begin(id('a'))
  await plays(125)
  assert.deepEqual(changes, [other])
  // The player shows it, by the address it came in.
  watch.begin(id('d'))
  says = none
  await plays(200)
  assert.deepEqual(asked.at(-1), {
    subtitle: id('d'),
    others: [id('b'), id('c')],
    references: [{ starts: [1, 2], whole: true }],
  })
  // She heard of the change, which is what is told of this film.
  assert.equal(told(), 0)
  watch.begin(id('b'))
  await plays(130)
  assert.deepEqual(asked.at(-1)!.others, [id('c')])
})

void test('the one she picked is not changed: only told of', async () => {
  const { watch, asked, plays, changes, told, now } = film(() => ({
    status: 200,
    body: none,
  }))
  now.picked = true
  watch.begin(id('a'))
  await plays(300)
  assert.deepEqual(asked[0]!.others, [])
  assert.equal(told(), 1)
  assert.equal(changes.length, 0)
  // Picked, or with its time, while the answer came: too late.
  const late = film(() => {
    late.now.picked = true
    return { status: 200, body: other }
  })
  late.watch.begin(id('a'))
  await late.plays(130)
  assert.equal(late.changes.length, 0)
})

void test('a file that does not come is asked for again, and one that could not be read three times', async () => {
  const lost = film(() => ({ status: 200, body: other }))
  lost.watch.begin(id('a'))
  await lost.plays(600)
  assert.equal(lost.changes.length, 3)
  const unread = film(() => ({ status: 200, body: { ...none, again: true } }))
  unread.watch.begin(id('a'))
  await unread.plays(600)
  assert.equal(unread.asked.length, 3)
  assert.equal(unread.told(), 1)
})

void test('an older server is asked once, and one that fails is asked again', async () => {
  const old = film(() => ({ status: 400 }))
  old.watch.begin(id('a'))
  await old.plays(600)
  assert.equal(old.asked.length, 1)
  assert.equal(old.told(), 0)
  const down = film(() => ({ status: 503 }))
  down.watch.begin(id('a'))
  await down.plays(200)
  assert.equal(down.asked.length, 2)
})
