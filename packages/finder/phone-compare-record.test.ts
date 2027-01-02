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
import {
  decideLook,
  finish,
  record,
  type Phone,
} from './phone-compare-record.ts'
import { SQUARE } from './phone-screen.ts'
import { NEXT, stopError } from './phone-stops.ts'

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

const LIST = '<node package="app.id" text="Buscar no Catálogo" />'
const TITLE = '<node package="app.id" resource-id="title-header" />'
/** A phone that is only folders. `at` runs before each recording is made. */
function madeUp(at: (name: string) => void = () => {}) {
  const did: string[] = []
  const shows = { screens: [LIST] as (string | undefined)[], died: false }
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
    // The last of them stays on the screen.
    screen: () =>
      shows.screens.length > 1 ? shows.screens.shift() : shows.screens[0],
    appDied: () => shows.died,
    wait: async () => {},
    evidence: async () => void did.push('evidence'),
    release: async () => void did.push('release'),
  }
  return {
    phone,
    did,
    shows,
    recorded: () => did.filter((each) => /^\d/.test(each)),
  }
}
/** What `screen-analyze` leaves of a recording: B is 60 ms faster in Back. */
function reader(
  pages: Record<string, Uint8Array> = {},
  lost?: string,
  unreadable?: string,
) {
  const read: string[] = []
  return {
    read,
    analyze: (from: string) => {
      const name = basename(from)
      read.push(name)
      if (name === unreadable)
        throw stopError('video-unreadable', 'ffmpeg ended with 1')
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
  assert.equal(
    (await finish(PLAN, out, analyze)).answers['#1']?.verdict,
    'passed',
  )
  assert.deepEqual(read, BLOCK)
  // Read once, and the pages do not stay.
  await finish(PLAN, out, analyze)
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
  assert.equal((await finish(PLAN, out, reader().analyze)).blocks, 2)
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
  assert.equal(
    (await finish(PLAN, out, analyze)).answers['#1']?.verdict,
    'unproven',
  )
  await record(PLAN, out, stopAt('5-b-1'), 2)
  const result = await finish(PLAN, out, analyze)
  assert.equal(result.blocks, 1)
  assert.equal(result.answers['#1']?.verdict, 'passed')
  assert.deepEqual(read, BLOCK)
})

/** The stop of a run whose screen is as `set` from `name` on. */
async function stopWith(
  t: TestContext,
  name: string,
  set: (shows: ReturnType<typeof madeUp>['shows']) => void,
) {
  const out = folder(t)
  const made = madeUp((each) => each === name && set(made.shows))
  return { out, stop: await record(PLAN, out, made.phone), made }
}
const verdictOf = async (out: string) =>
  (await finish(PLAN, out, reader().analyze)).answers['#1']?.verdict

void test('another page at the end of B fails, and the phone is not used again', async (t) => {
  const { out, stop } = await stopWith(
    t,
    '1-b-1',
    (shows) => (shows.screens = [TITLE]),
  )
  assert.equal(stop?.reason, 'wrong-page')
  assert.equal(stop?.next, NEXT.failed)
  const again = madeUp()
  await record(PLAN, out, again.phone)
  assert.deepEqual(again.did, [])
  assert.equal(await verdictOf(out), 'failed')
})

void test('the last page is read again after a dump that failed or something that passed over it', async (t) => {
  const { stop, made } = await stopWith(
    t,
    '1-b-1',
    (shows) => (shows.screens = [undefined, TITLE, LIST]),
  )
  assert.equal(stop, undefined)
  assert.equal(made.recorded().length, 12)
})

void test('at the end of B, only its own page or its death fails it', async (t) => {
  const other = '<node package="com.android.systemui" />'
  const broken = '<node package="app.id" text="Esta página não abriu" />'
  for (const [screen, died, reason, next] of [
    [undefined, false, 'screen-unread', NEXT.again],
    [other, false, 'app-behind', NEXT.again],
    [broken, false, 'error-page', NEXT.again],
    [other, true, 'app-died', NEXT.failed],
  ] as const) {
    const { out, stop } = await stopWith(t, '1-b-1', (shows) =>
      Object.assign(shows, { screens: [screen], died }),
    )
    assert.deepEqual([stop?.reason, stop?.next], [reason, next])
    assert.equal(
      await verdictOf(out),
      next === NEXT.failed ? 'failed' : 'unproven',
      reason,
    )
  }
})

void test('A on a wrong page is no fault of B: the run goes on', async (t) => {
  const { out, stop } = await stopWith(
    t,
    '0-a-2',
    (shows) => (shows.screens = [TITLE]),
  )
  assert.deepEqual([stop?.reason, stop?.next], ['wrong-page', NEXT.again])
  const again = madeUp()
  assert.equal(await record(PLAN, out, again.phone), undefined)
  assert.equal(again.recorded()[0], '0-a-2')
  assert.equal(await verdictOf(out), 'passed')
})

void test('of the pages a rehearsal walks, only those of the plan count against B', async (t) => {
  for (const [kind, reason, next] of [
    ['open-settings', 'page-not-open', NEXT.again],
    ['open-list', 'error-page', NEXT.again],
    ['open-list', 'page-not-open', NEXT.failed],
    ['open-list', 'app-died', NEXT.failed],
  ] as const) {
    const out = folder(t)
    await record(
      PLAN,
      out,
      madeUp((name) => {
        if (name === '1-b-1') throw new Error('the cable')
      }).phone,
    )
    const { phone } = madeUp()
    phone.rehearse = async () => {
      throw stopError(reason, 'after 15 s', kind)
    }
    const stop = await record(PLAN, out, phone)
    assert.deepEqual([stop?.kind, stop?.next], [kind, next], reason)
  }
})

void test('an app that died in the route of B fails it, and another app in front does not', async (t) => {
  for (const [reason, next] of [
    ['app-died', NEXT.failed],
    ['app-behind', NEXT.again],
  ] as const) {
    const out = folder(t)
    const { phone } = madeUp((name) => {
      if (name === '1-b-1') throw stopError(reason, 'guard 7')
    })
    assert.equal((await record(PLAN, out, phone))?.next, next)
    assert.equal(
      await verdictOf(out),
      reason === 'app-died' ? 'failed' : 'unproven',
    )
  }
})

void test('an interrupted run releases the phone, blames nobody and goes on later', async (t) => {
  const out = folder(t)
  const interrupt = new AbortController()
  const cut = madeUp((name) => {
    if (name !== '1-b-1') return
    interrupt.abort()
    throw stopError('page-not-open', 'cut', 'open-list')
  })
  const stop = await record(PLAN, out, cut.phone, 1, interrupt.signal)
  assert.equal(stop?.reason, 'interrupted')
  assert.equal(cut.did.at(-1), 'release')
  assert.equal(cut.recorded().length, 3)
  // Also where no step fails by itself.
  const quiet = new AbortController()
  const on = madeUp(() => quiet.abort())
  await record(PLAN, out, on.phone, 1, quiet.signal)
  assert.deepEqual(on.did.slice(-2), ['1-b-1', 'release'])
  const rest = madeUp()
  await record(PLAN, out, rest.phone)
  assert.equal(rest.recorded()[0], '1-b-2')
})

void test('the text of an error stays on this machine: only its reason and code leave', async (t) => {
  const out = folder(t)
  const { phone } = madeUp((name) => {
    if (name === '1-b-1')
      throw Object.assign(new Error('adb: /home/ana/secret'), { status: 20 })
  })
  await record(PLAN, out, phone)
  const failed = madeUp(() => {
    throw stopError('app-died', '/home/ana/secret')
  })
  await record(PLAN, out, failed.phone)
  await finish(PLAN, out, reader().analyze)
  const send = join(out, 'send')
  const sent = readdirSync(send)
    .map((name) => readFileSync(join(send, name), 'utf8'))
    .join()
  assert.doesNotMatch(sent, /secret/)
  assert.match(sent, /"code": "exit 20"/)
  assert.match(sent, /"reason": "app-died"/)
  assert.match(readFileSync(join(out, 'stops.json'), 'utf8'), /secret/)
})

void test('a video that cannot be read is made again, and the second time stops with the reason', async (t) => {
  const out = folder(t)
  await record(PLAN, out, madeUp().phone)
  const { read, analyze } = reader({}, undefined, '2-b-3')
  const first = await finish(PLAN, out, analyze)
  assert.deepEqual(
    [first.stop?.reason, first.stop?.next],
    ['video-unreadable', NEXT.again],
  )
  // The others are read all the same.
  assert.equal(read.length, 12)
  const again = madeUp()
  assert.equal(await record(PLAN, out, again.phone), undefined)
  assert.deepEqual(again.recorded(), ['2-b-3'])
  const second = await finish(PLAN, out, analyze)
  assert.equal(second.stop?.next, NEXT.unreadable)
  const never = madeUp()
  assert.equal(
    (await record(PLAN, out, never.phone))?.reason,
    'video-unreadable',
  )
  assert.deepEqual(never.did, [])
})

void test('a machine that cannot read any video puts no recording aside', async (t) => {
  const out = folder(t)
  await record(PLAN, out, madeUp().phone)
  await assert.rejects(
    finish(PLAN, out, () => {
      throw new Error('spawnSync ffmpeg ENOENT')
    }),
    /ENOENT/,
  )
  assert.equal(await verdictOf(out), 'passed')
})

void test('a page that differs from the first recording waits for a look', async (t) => {
  const out = folder(t)
  await record(PLAN, out, madeUp().phone)
  const { analyze } = reader({ '2-b-1#3': PAGES.other })
  const verdict = async () =>
    (await finish(PLAN, out, analyze)).answers['#1']?.verdict
  assert.equal(await verdict(), 'unproven')
  assert.throws(
    () => decideLook(out, '2-b-1', 2, 'right', 'the same'),
    /2-b-1 #2/,
  )
  decideLook(out, '2-b-1', 3, 'right', 'a picture had not arrived')
  assert.equal(await verdict(), 'passed')
  decideLook(out, '2-b-1', 3, 'wrong', 'the list is at its top')
  assert.equal(await verdict(), 'failed')
})

void test('a command outside the video has its recording made again', async (t) => {
  const out = folder(t)
  await record(PLAN, out, madeUp().phone)
  const short = await finish(PLAN, out, reader({}, '2-b-3').analyze)
  assert.deepEqual([short.blocks, short.stop?.reason], [0, 'video-short'])
  const again = madeUp()
  await record(PLAN, out, again.phone)
  assert.deepEqual(again.recorded(), ['2-b-3'])
  assert.equal((await finish(PLAN, out, reader().analyze)).blocks, 1)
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
  assert.equal(stop?.reason, 'recording-cut')
})

void test('the rule cannot change once something is recorded', async (t) => {
  const out = folder(t)
  await record(PLAN, out, madeUp().phone)
  const other = { ...PLAN, changes: { '#1': { gain: [], touches: [] } } }
  await assert.rejects(record(other, out, madeUp().phone), /plan/)
  await assert.rejects(
    finish(other, out, () => {}),
    /plan/,
  )
})
