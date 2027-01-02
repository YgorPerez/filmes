import assert from 'node:assert/strict'
import test from 'node:test'
import {
  armOf,
  judge,
  readPlan,
  type Arm,
  type Trial,
} from './phone-compare.ts'
import type { Reason } from './phone-stops.ts'

const SHA = 'a'.repeat(64)
const build = { apk: 'a.apk', sha256: SHA, commit: '1d5b1702c' }
const PLAN = {
  app: 'cloud.temestudo.finder.lab',
  profile: 'Bruno',
  server: '1d5b1702c',
  builds: { a: build, b: { ...build, apk: 'b.apk', sha256: 'b'.repeat(64) } },
  changes: {
    '#1': { gain: ['back-list'], touches: ['open-list'] },
    '#2': { gain: ['open-playback'] },
  },
  control: 'open-settings',
}
const PAUSES = {
  ...PLAN,
  builds: { a: build },
  changes: undefined,
  control: undefined,
  pauses: [3000, 1500],
}

void test('a plan gives the kinds to record: what the changes touch, and the control', () => {
  const plan = readPlan(PLAN)
  assert.deepEqual([...plan.kinds].sort(), [
    'back-list',
    'open-list',
    'open-playback',
    'open-settings',
  ])
  assert.ok(plan.type === 'comparison')
  assert.deepEqual(plan.changes['#1']?.touches, ['open-list', 'back-list'])
  assert.equal(readPlan(PAUSES).kinds.length, 8)
})

void test('a plan that cannot be judged says everything that is wrong', () => {
  const wrong = (change: object, why: RegExp) =>
    assert.throws(() => readPlan({ ...PLAN, ...change }), why)
  wrong({ control: 'open-list' }, /#1 can touch the control, open-list/)
  wrong({ control: 'menu' }, /control.*menu/)
  wrong({ changes: {} }, /no change/)
  wrong({ changes: { '#1': { gain: [] } } }, /#1.*faster/)
  wrong({ changes: { '#1': { gain: ['open-door'] } } }, /#1.*open-door/)
  wrong({ builds: { a: build } }, /build b/)
  wrong({ builds: { a: build, b: build } }, /same APK/)
  wrong({ builds: { a: build, b: { ...build, sha256: 'x' } } }, /b.*sha256/)
  wrong({ pause: 200 }, /pause/)
  // `in` would find it in any object.
  wrong({ control: 'toString' }, /control.*toString/)
  wrong({ profile: '', server: 1 }, /profile[^]*server/)
  assert.throws(() => readPlan({ ...PAUSES, pauses: [1500, 3000] }), /pauses/)
  assert.throws(() => readPlan('text'), /plan/)
})

void test('a pause whose route outlasts a video is refused', () => {
  const kinds = ['open-list', 'back-list', 'open-shelf', 'back-shelf']
  const plan = (pause: number) => () => readPlan({ ...PLAN, pause })
  assert.doesNotThrow(plan(3000))
  assert.throws(plan(12_000), /12000 ms[^]*180 s/)
  assert.throws(
    () => readPlan({ ...PAUSES, kinds, pauses: [12_000, 3000] }),
    /180 s/,
  )
})

const PER_RECORDING = 4
type World = { trials: Trial[]; blocks: number }
/** Both builds alike, but B is `gain` ms faster where a change must gain. */
function world(blocks = 1, gain = 60): World {
  const trials: Trial[] = []
  for (let round = 0; round < blocks * 4; round++)
    for (let n = 1; n <= 3; n++)
      for (const kind of readPlan(PLAN).kinds)
        for (let each = 0; each < PER_RECORDING; each++) {
          const arm = armOf(round)
          const gains = ['back-list', 'open-playback'].includes(kind)
          const response =
            300 + each * 5 + n * 2 - (arm === 'b' && gains ? gain : 0)
          trials.push({
            round,
            arm,
            recording: `${round}-${arm}-${n}`,
            index: trials.length,
            kind,
            verdict: 'answered',
            response,
            settled: response + 50,
          })
        }
  return { trials, blocks }
}
const inB = (w: World, kind: string) =>
  w.trials.filter((t) => t.arm === 'b' && t.kind === kind)
const later = (trials: Trial[], ms: number) => {
  for (const t of trials) {
    t.response! += ms
    t.settled! += ms
  }
}
const verdicts = (w: World, more: Partial<Parameters<typeof judge>[1]> = {}) =>
  Object.fromEntries(
    Object.entries(
      judge(readPlan(PLAN), { looks: [], stops: [], ...w, ...more }).answers,
    ).map(([name, each]) => [name, each.verdict]),
  )
const after = (harm: (w: World) => void, blocks = 1) => {
  const w = world(blocks)
  harm(w)
  return verdicts(w)
}

void test('a gain passes from its limit or its margin, fails when it misses by more than the margin, and is unproven between', () => {
  const of = (gain: number) => verdicts(world(1, gain))
  // back-list: 16.7 of limit, 16 of margin. open-playback: 28 of margin.
  assert.deepEqual(of(28.1), { '#1': 'passed', '#2': 'passed' })
  assert.deepEqual(of(27.9), { '#1': 'passed', '#2': 'unproven' })
  assert.deepEqual(of(16.6), { '#1': 'unproven', '#2': 'unproven' })
  assert.deepEqual(of(0.6), { '#1': 'failed', '#2': 'unproven' })
  assert.deepEqual(of(-11.4), { '#1': 'failed', '#2': 'failed' })
})

void test('a gain that does not show in every pair of rounds is unproven', () => {
  const late = (w: World) =>
    later(
      inB(w, 'back-list').filter((t) => t.round === 1),
      61,
    )
  assert.deepEqual(after(late), { '#1': 'unproven', '#2': 'passed' })
})

void test('another block narrows the margin', () => {
  assert.equal(verdicts(world(1, 21))['#2'], 'unproven')
  assert.equal(verdicts(world(2, 21))['#2'], 'passed')
})

void test('a kind the change can touch may not get slower: 25 ms, and the margin over it', () => {
  const slower = (ms: number) => after((w) => later(inB(w, 'open-list'), ms))
  assert.deepEqual(slower(24.9), { '#1': 'passed', '#2': 'passed' })
  assert.deepEqual(slower(41.9), { '#1': 'unproven', '#2': 'passed' })
  assert.deepEqual(slower(42.1), { '#1': 'failed', '#2': 'passed' })
})

void test('each measure is judged by its own medians: a page later to rest fails, whatever its response did', () => {
  const rest = (ms: number) => (w: World) => {
    for (const t of inB(w, 'open-list')) t.settled! += ms
  }
  assert.deepEqual(after(rest(500)), { '#1': 'failed', '#2': 'passed' })
  // In one pair of rounds only.
  const once = (w: World) => {
    for (const t of inB(w, 'open-list')) if (t.round === 1) t.settled! += 500
  }
  assert.deepEqual(after(once), { '#1': 'unproven', '#2': 'passed' })
})

void test('one far sample does not change a verdict, several do', () => {
  const far = (count: number) =>
    after((w) => later(inB(w, 'open-list').slice(0, count), 2500))
  assert.equal(far(1)['#1'], 'passed')
  assert.equal(far(6)['#1'], 'unproven')
  // In both rounds of B.
  const both = after((w) =>
    later(
      inB(w, 'open-list').filter((_, at) => at % 12 < 8),
      2500,
    ),
  )
  assert.equal(both['#1'], 'failed')
})

void test('a control that moved leaves every time unproven', () => {
  for (const ms of [-17, 17])
    assert.deepEqual(
      after((w) => later(inB(w, 'open-settings'), ms)),
      { '#1': 'unproven', '#2': 'unproven' },
    )
})

const all = (verdict: string) => ({ '#1': verdict, '#2': verdict })
void test('a wrong page or an unanswered command in B fails every change, and in A decides none', () => {
  const look = (recording: string, verdict: 'right' | 'wrong' | null) => ({
    looks: [
      {
        recording,
        arm: recording.includes('b') ? ('b' as Arm) : ('a' as Arm),
        index: 7,
        kind: 'open-list',
        distance: 9,
        verdict,
      },
    ],
  })
  assert.deepEqual(verdicts(world(), look('1-b-1', 'wrong')), all('failed'))
  assert.deepEqual(verdicts(world(), look('1-b-1', 'right')), all('passed'))
  assert.deepEqual(verdicts(world(), look('1-b-1', null)), all('unproven'))
  assert.deepEqual(verdicts(world(), look('0-a-1', 'wrong')), all('passed'))
  const stop = (recording: string, reason: Reason = 'wrong-page') => ({
    stops: [
      {
        at: '',
        recording,
        arm: recording.includes('b') ? ('b' as Arm) : ('a' as Arm),
        reason,
        why: 'another page',
        next: '',
      },
    ],
  })
  assert.deepEqual(verdicts(world(), stop('1-b-2')), all('failed'))
  assert.deepEqual(
    verdicts({ trials: [], blocks: 0 }, stop('1-b-2')),
    all('failed'),
  )
  assert.deepEqual(verdicts(world(), stop('1-b-2', 'app-died')), all('failed'))
  assert.deepEqual(
    verdicts(world(), stop('1-b-2', 'app-behind')),
    all('passed'),
  )
  assert.deepEqual(verdicts(world(), stop('0-a-2')), all('passed'))
  const silent = (arm: string) => (w: World) => {
    const trial = w.trials.find((t) => t.arm === arm && t.kind === 'open-list')!
    Object.assign(trial, {
      verdict: 'unchanged',
      response: undefined,
      settled: undefined,
    })
  }
  assert.deepEqual(after(silent('b')), all('failed'))
  // Only what needs that kind has nothing to compare with.
  assert.deepEqual(after(silent('a')), { '#1': 'unproven', '#2': 'passed' })
})

void test('without a whole block nothing is proved', () =>
  assert.deepEqual(verdicts({ trials: [], blocks: 0 }), all('unproven')))

void test('a shorter pause can be used when no kind moves beyond its margin', () => {
  const plan = readPlan({ ...PAUSES, kinds: ['open-list', 'back-list'] })
  const usable = (harm: (w: World) => void) => {
    const w = world(1, 0)
    w.trials = w.trials.filter((t) => plan.kinds.includes(t.kind))
    harm(w)
    return judge(plan, { ...w, looks: [], stops: [] }).answers['1500 ms']
      ?.verdict
  }
  assert.equal(
    usable(() => {}),
    'passed',
  )
  assert.equal(
    usable((w) => later(inB(w, 'back-list'), 15.9)),
    'passed',
  )
  // Faster is another time too.
  for (const ms of [-16.1, 16.1])
    assert.equal(
      usable((w) => later(inB(w, 'back-list'), ms)),
      'failed',
    )
  // The page at rest moved, and the response did not.
  assert.equal(
    usable((w) => {
      for (const t of inB(w, 'back-list')) t.settled! += 300
    }),
    'failed',
  )
})
