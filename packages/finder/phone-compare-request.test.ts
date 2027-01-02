import assert from 'node:assert/strict'
import test from 'node:test'
import { packageOf, zipOf } from './phone-compare-request.ts'
import { NEXT } from './phone-stops.ts'

const COMMITS = { base: '1'.repeat(40), change: '2'.repeat(40) }
const TOOLS = '3'.repeat(40)
const SHA = { a: 'a'.repeat(64), b: 'b'.repeat(64) }
const PLAN = {
  ticket: 'filmes#6352',
  app: 'cloud.temestudo.finder.lab',
  profile: 'Bruno',
  server: 'base',
  builds: {
    a: { apk: 'out/base.apk', commit: 'base' },
    b: { apk: 'out/change.apk', commit: 'change' },
  },
  changes: {
    '#6310': { gain: ['back-list'], touches: ['open-list'] },
    '#6326': { gain: ['open-playback'] },
  },
  control: 'back-settings',
  pause: 1500,
}
const PAUSES = {
  ...PLAN,
  builds: { a: PLAN.builds.a },
  changes: undefined,
  control: undefined,
  pause: undefined,
  pauses: [3000, 1500],
}
/** The files and the history of a machine, made up. */
const machine = {
  tools: TOOLS,
  sha256: (apk: string) => (apk.includes('base') ? SHA.a : SHA.b),
  commit: (name: string) => {
    const found = Object.entries(COMMITS).find(([each]) => each === name)
    if (!found) throw new Error(`no commit ${name}`)
    return found[1]
  },
}
const pack = (change: object = {}, blocks?: number) =>
  packageOf({ ...PLAN, ...change }, machine, blocks)
const stepsOf = (made: ReturnType<typeof pack>) => made.request.steps.join('\n')

void test('the hashes and the commits come from the files and the history, not from the plan', () => {
  const { plan, request } = pack()
  assert.deepEqual(plan.builds, {
    a: { apk: 'a.apk', sha256: SHA.a, commit: COMMITS.base },
    b: { apk: 'b.apk', sha256: SHA.b, commit: COMMITS.change },
  })
  assert.equal(plan.server, COMMITS.base)
  assert.deepEqual(request.build, { apk_sha256: SHA.a })
  const first = request.steps[0]!
  for (const each of [SHA.a, SHA.b, COMMITS.base, TOOLS])
    assert.ok(first.includes(each), each)
  assert.match(request.purpose, new RegExp(COMMITS.change))
})

void test('a plan whose hash is of another file is refused', () => {
  const builds = {
    ...PLAN.builds,
    b: { ...PLAN.builds.b, sha256: 'c'.repeat(64) },
  }
  assert.throws(() => pack({ builds }), /change\.apk/)
  builds.b.sha256 = SHA.b
  assert.equal(pack({ builds }).plan.builds.b.sha256, SHA.b)
})

void test('the package is the plan and the APKs', () => {
  assert.deepEqual(pack().apks, {
    'a.apk': 'out/base.apk',
    'b.apk': 'out/change.apk',
  })
  // One build at two pauses.
  assert.deepEqual(packageOf({ ...PLAN, ...PAUSES }, machine).apks, {
    'a.apk': 'out/base.apk',
  })
})

void test('the plan of the package gives the same package', () => {
  const { plan, request } = pack()
  const again = packageOf(JSON.parse(JSON.stringify(plan)), {
    ...machine,
    sha256: (apk) => (apk === 'a.apk' ? SHA.a : SHA.b),
    commit: (name) => name,
  })
  assert.deepEqual(again.request, request)
})

void test('the request has what the queue asks for', () => {
  const { steps, measure, purpose, minutes, build, ...rest } = pack().request
  assert.deepEqual(rest, {
    emulation: false,
    ticket: 'filmes#6352',
    device: 'redmi',
    requester: 'filmes, ticket 6352',
    device_only_reason: rest.device_only_reason,
    setup: 'finder lab, invented people, local server',
    apps: ['cloud.temestudo.finder.lab'],
    quiet: true,
    unbroken: true,
  })
  assert.match(rest.device_only_reason, /milliseconds/)
  assert.match(purpose, /#6310[^]*back-list[^]*#6326[^]*open-playback/)
  assert.match(measure.join('\n'), /OUT\/send/)
  assert.ok(Number.isInteger(minutes) && build && steps.length)
})

void test('the steps prepare without the phone, run one command, and give back only send', () => {
  const { steps } = pack().request
  const at = (what: RegExp) => steps.findIndex((each) => what.test(each))
  const prepare = at(/-run\.ts check /)
  const run = at(/-run\.ts run [^]*--serial SERIAL/)
  const finish = at(/-run\.ts finish /)
  const look = at(/-run\.ts look /)
  assert.ok(prepare === 0 && run > prepare && finish > run && look > finish)
  assert.match(steps[prepare]!, /without the phone[^]*return the request/)
  assert.match(steps[run]!, /unlocked/)
  // What `run` prints after a stop is what the request explains.
  for (const next of Object.values(NEXT))
    assert.ok(steps[run + 1]!.includes(next))
  assert.match(steps.at(-1)!, /only OUT\/send[^]*[Vv]ideos[^]*stay/)
  // The queue refuses a step that leans on another request.
  assert.doesNotMatch(stepsOf(pack()), /request \d|as in \d/)
})

void test('one checkout when the tools and the server are at one commit, two otherwise', () => {
  assert.match(stepsOf(pack()), /SERVER/)
  const one = packageOf(PLAN, { ...machine, tools: COMMITS.base })
  assert.doesNotMatch(stepsOf(one), /SERVER/)
})

void test('the minutes follow the plan: its pages, its pause and its blocks', () => {
  const minutes = (change: object = {}, blocks?: number) =>
    pack(change, blocks).request.minutes
  const onePage = { '#6310': PLAN.changes['#6310'] }
  const near = { changes: onePage, control: 'open-shelf' }
  assert.ok(minutes(near) < minutes())
  assert.ok(minutes() < minutes({ pause: 3000 }))
  // The spec's own figures: about 20 for a page, about 25 for more.
  assert.ok(minutes(near) >= 15 && minutes(near) <= 23, `${minutes(near)}`)
  assert.ok(minutes() >= 18 && minutes() <= 28, `${minutes()}`)
})

void test('an extension makes the next block in the folder that was kept', () => {
  const [first, more] = [pack(), pack({}, 2)]
  const kept = /phone-compare-[\da-f]{8}/.exec(stepsOf(first))?.[0]
  assert.ok(kept && stepsOf(more).includes(kept))
  assert.match(stepsOf(more), /--blocks 2/)
  assert.doesNotMatch(stepsOf(first), /--blocks/)
  assert.match(more.request.steps[0]!, /not there[^]*return the request/)
  // Only what is missing is recorded.
  assert.equal(more.request.minutes, first.request.minutes)
  // Another plan has another folder.
  assert.ok(!stepsOf(pack({ pause: 2000 })).includes(kept))
})

void test('a check of two pauses asks for that, with one APK', () => {
  const { request } = packageOf(PAUSES, machine)
  assert.match(request.purpose, /1500 ms[^]*3000 ms/)
  assert.ok(!stepsOf({ request } as ReturnType<typeof pack>).includes('b.apk'))
})

void test('only the lab app, with its invented people, and only for a ticket', () => {
  assert.throws(() => pack({ app: 'cloud.temestudo.finder' }), /lab/)
  assert.throws(() => pack({ ticket: undefined }), /ticket/)
  assert.throws(() => pack({ ticket: '6352' }), /ticket/)
  assert.throws(() => pack({ control: 'menu' }), /menu/)
  for (const blocks of [0, 1.5, NaN])
    assert.throws(() => pack({}, blocks), /blocks/)
})

void test('the plan goes in a zip that gives it back', () => {
  const text = '{ "profile": "Ação" }'
  const zip = zipOf('plan.json', text)
  const directory = zip.readUInt32LE(zip.length - 6)
  assert.equal(zip.readUInt32LE(directory), 0x02014b50)
  const [size, name] = [zip.readUInt32LE(18), zip.readUInt16LE(26)]
  assert.equal(zip.toString('utf8', 30, 30 + name), 'plan.json')
  assert.equal(zip.toString('utf8', 30 + name, 30 + name + size), text)
  assert.equal(30 + name + size, directory)
})
