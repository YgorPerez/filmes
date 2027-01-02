import assert from 'node:assert/strict'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { readPlan, type Arm } from './phone-compare.ts'
import { finish, look, record, type Phone } from './phone-compare-record.ts'
import { SQUARE } from './phone-screen.ts'

const build = { apk: 'a.apk', sha256: 'a'.repeat(64), commit: 'abc' }
const PLAN = readPlan({
  app: 'app.id',
  profile: 'Ana',
  server: 'abc',
  builds: { a: build, b: { ...build, sha256: 'b'.repeat(64) } },
  changes: { '#1': { gain: ['back-list'] } },
  control: 'open-list',
})
const ROUTE = ['open-list', 'back-list', 'open-list', 'back-list']
/** Stripes: a page of its own for each width. */
const page = (width: number) =>
  Uint8Array.from({ length: SQUARE * SQUARE }, (_, at) =>
    Math.floor(at / SQUARE / width) % 2 ? 200 : 0,
  )
const PAGES = { title: page(20), list: page(33), other: page(60) }

function folder(t: TestContext) {
  const out = mkdtempSync(join(tmpdir(), 'phone-compare-'))
  t.after(() => rmSync(out, { recursive: true, force: true }))
  return out
}

/** A phone that is only folders. `at` runs before each recording is made. */
function madeUp(at: (name: string) => void = () => {}) {
  const did: string[] = []
  let right = true
  const phone: Phone = {
    start: async () => void did.push('start'),
    install: async (arm: Arm) => void did.push(`install ${arm}`),
    rehearse: async () => void did.push('rehearse'),
    record: async (to) => {
      const name = basename(to)
      at(name)
      did.push(name)
      mkdirSync(to)
      const marks = ROUTE.map((kind, n) => `mark trial ${n} ${kind} tap top`)
      writeFileSync(join(to, 'plan.txt'), ['clock', ...marks].join('\n'))
      writeFileSync(
        join(to, 'run.txt'),
        marks.map((each) => `${each} 123`).join('\n'),
      )
      writeFileSync(join(to, 'screen.mp4'), 'video')
    },
    onLastPage: async () => right,
    evidence: async () => void did.push('evidence'),
    release: async () => void did.push('release'),
  }
  return {
    phone,
    did,
    wrongPage: () => (right = false),
    recorded: () => did.filter((each) => /^\d/.test(each)),
  }
}
/** What `screen-analyze` leaves of a recording: B is 60 ms faster in Back. */
function reader(pages: Record<string, Uint8Array> = {}, lost?: string) {
  const read: string[] = []
  return {
    read,
    analyze: (from: string) => {
      const name = basename(from)
      read.push(name)
      const trials = ROUTE.map((kind, index) => {
        const fast = name.includes('-b-') && kind === 'back-list' ? 60 : 0
        return {
          index,
          kind,
          verdict: name === lost && index === 3 ? 'unrecorded' : 'answered',
          response: 300 - fast,
          settled: 350 - fast,
        }
      })
      const ends = ROUTE.map(
        (kind, index) =>
          pages[`${name}#${index}`] ??
          (kind === 'open-list' ? PAGES.title : PAGES.list),
      )
      writeFileSync(
        join(from, 'stills.gray'),
        Buffer.concat(ends.flatMap((end) => [PAGES.other, end, end])),
      )
      writeFileSync(join(from, 'results.json'), JSON.stringify({ trials }))
    },
  }
}
const BLOCK = ['0-a', '1-b', '2-b', '3-a'].flatMap((round) =>
  [1, 2, 3].map((n) => `${round}-${n}`),
)

void test('a run is one A B B A block of three recordings each, rehearsed once, and leaves the videos for after the phone is free', async (t) => {
  const out = folder(t)
  const { phone, did } = madeUp()
  assert.equal(await record(PLAN, out, phone), undefined)
  assert.deepEqual(did, [
    'start',
    'install a',
    'rehearse',
    ...BLOCK.slice(0, 3),
    'install b',
    ...BLOCK.slice(3, 9),
    'install a',
    ...BLOCK.slice(9),
    'release',
  ])
  const { read, analyze } = reader()
  assert.equal(finish(PLAN, out, analyze).answers['#1']?.verdict, 'passed')
  assert.deepEqual(read, BLOCK)
  // Read once, and the pages do not stay.
  finish(PLAN, out, analyze)
  assert.equal(read.length, 12)
  assert.ok(!existsSync(join(out, '0-a-1', 'stills.gray')))
  assert.match(
    readFileSync(join(out, 'send', 'verdict.txt'), 'utf8'),
    /#1: passed/,
  )
})

void test('another block goes onto a finished run, and nothing is recorded again', async (t) => {
  const out = folder(t)
  await record(PLAN, out, madeUp().phone)
  const again = madeUp()
  await record(PLAN, out, again.phone)
  assert.deepEqual(again.did, [])
  const more = madeUp()
  await record(PLAN, out, more.phone, 2)
  assert.deepEqual(
    [more.recorded().length, more.recorded()[0], more.recorded().at(-1)],
    [12, '4-a-1', '7-a-3'],
  )
  assert.equal(finish(PLAN, out, reader().analyze).blocks, 2)
})

void test('after a stop it says what to do, goes on from the recording that was cut, and keeps it', async (t) => {
  const out = folder(t)
  const cut = madeUp((name) => {
    if (name !== '1-b-2') return
    mkdirSync(join(out, name))
    throw new Error('the cable')
  })
  const stop = await record(PLAN, out, cut.phone)
  assert.equal(stop?.recording, '1-b-2')
  assert.equal(stop?.why, 'the cable')
  assert.match(stop?.next ?? '', /run/)
  assert.deepEqual(cut.did.slice(-2), ['evidence', 'release'])
  const on = madeUp()
  await record(PLAN, out, on.phone)
  assert.deepEqual(on.recorded(), BLOCK.slice(4))
  assert.ok(readdirSync(out).some((each) => each.startsWith('1-b-2.cut-')))
})

void test('a run stopped after a whole block is judged by it, and one without a block is not', async (t) => {
  const out = folder(t)
  const stopAt = (at: string) =>
    madeUp((name) => {
      if (name === at) throw new Error('the owner took the phone')
    }).phone
  await record(PLAN, out, stopAt('3-a-1'), 2)
  const { read, analyze } = reader()
  assert.equal(finish(PLAN, out, analyze).answers['#1']?.verdict, 'unproven')
  await record(PLAN, out, stopAt('5-b-1'), 2)
  const result = finish(PLAN, out, analyze)
  assert.equal(result.blocks, 1)
  assert.equal(result.answers['#1']?.verdict, 'passed')
  assert.deepEqual(read, BLOCK)
})

void test('another page at the end of B fails, and the phone is not used again', async (t) => {
  const out = folder(t)
  const bad = madeUp((name) => {
    if (name === '1-b-1') bad.wrongPage()
  })
  const stop = await record(PLAN, out, bad.phone)
  assert.equal(stop?.page, true)
  const again = madeUp()
  await record(PLAN, out, again.phone)
  assert.deepEqual(again.did, [])
  const { analyze } = reader()
  assert.equal(finish(PLAN, out, analyze).answers['#1']?.verdict, 'failed')
})

void test('a page that differs from the first recording waits for a look', async (t) => {
  const out = folder(t)
  await record(PLAN, out, madeUp().phone)
  const { analyze } = reader({ '2-b-1#3': PAGES.other })
  const verdict = () => finish(PLAN, out, analyze).answers['#1']?.verdict
  assert.equal(verdict(), 'unproven')
  assert.throws(() => look(out, '2-b-1', 2, 'right', 'the same'), /2-b-1 #2/)
  look(out, '2-b-1', 3, 'right', 'a picture had not arrived')
  assert.equal(verdict(), 'passed')
  look(out, '2-b-1', 3, 'wrong', 'the list is at its top')
  assert.equal(verdict(), 'failed')
})

void test('a command outside the video has its recording made again', async (t) => {
  const out = folder(t)
  await record(PLAN, out, madeUp().phone)
  assert.equal(finish(PLAN, out, reader({}, '2-b-3').analyze).blocks, 0)
  const again = madeUp()
  await record(PLAN, out, again.phone)
  assert.deepEqual(again.recorded(), ['2-b-3'])
  assert.equal(finish(PLAN, out, reader().analyze).blocks, 1)
})

void test('a recording that did not reach its end stops the run', async (t) => {
  const out = folder(t)
  const { phone } = madeUp()
  const whole = phone.record
  phone.record = async (to, ...rest) => {
    await whole(to, ...rest)
    writeFileSync(join(to, 'run.txt'), 'mark trial 0 open-list tap top 1')
  }
  const stop = await record(PLAN, out, phone)
  assert.match(stop?.why ?? '', /did not reach the end/)
})

void test('the rule cannot change once something is recorded', async (t) => {
  const out = folder(t)
  await record(PLAN, out, madeUp().phone)
  const other = { ...PLAN, changes: { '#1': { gain: [], touches: [] } } }
  await assert.rejects(record(other, out, madeUp().phone), /plan/)
  assert.throws(() => finish(other, out, () => {}), /plan/)
})
