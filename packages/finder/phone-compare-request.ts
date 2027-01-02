// What goes to the device queue for a comparison (#6351): its plan with the
// hashes and commits filled in, the APKs, and the request, whose steps and
// minutes follow the plan. `phone-compare-run.ts package` writes it.
import { createHash } from 'node:crypto'
import { crc32 } from 'node:zlib'
import { LAB_PACKAGE } from '../../scripts/lab-apk-check.ts'
import {
  PER_ROUND,
  PLAN_FIELDS,
  readBlocks,
  readPlan,
  ROUNDS,
  routeSeconds,
  type Plan,
} from './phone-compare.ts'
import { phoneRoute } from './phone-routes.ts'
import { NEXT } from './phone-stops.ts'

/** What of this machine a package depends on. */
export type Machine = {
  /** The commit of these tools. */
  tools: string
  sha256: (apk: string) => string
  /** The whole name of a commit, or throws. */
  commit: (name: string) => string
}

type Written = Record<string, unknown> & {
  builds?: Record<string, Record<string, unknown> | undefined>
}

/** The plan as the keeper gets it, and where each of its APKs is here. */
function complete(written: Written, machine: Machine) {
  const plan: Record<string, unknown> = Object.fromEntries(
    // The rest of what someone wrote in it stays here.
    PLAN_FIELDS.filter((name) => written[name] !== undefined).map((name) => [
      name,
      written[name],
    ]),
  )
  const apks: Record<string, string> = {}
  const builds: Record<
    string,
    { apk: string; sha256: string; commit: string }
  > = {}
  for (const [arm, build] of Object.entries(written.builds ?? {})) {
    const from = build?.apk
    if (typeof from !== 'string') throw new Error(`build ${arm} has no apk`)
    const sha256 = machine.sha256(from)
    if (build?.sha256 !== undefined && build.sha256 !== sha256)
      throw new Error(`${from} is not the build the plan has the sha256 of`)
    const apk = `${arm}.apk`
    apks[apk] = from
    builds[arm] = { apk, sha256, commit: machine.commit(String(build?.commit)) }
  }
  return {
    plan: { ...plan, server: machine.commit(String(written.server)), builds },
    apks,
  }
}

/** What the phone is taken for besides the routes, in seconds, about. */
const START_S = 90
const INSTALL_S = 45
const INSTALLS = 3
const RECORDING_S = 12
/** A rehearsal reads the screen before and after each command. */
const READS_S = 6

/** The minutes of the phone that one block takes. */
function minutesOf(plan: Plan) {
  const { app, kinds, pauses } = plan
  const commands = phoneRoute('pages', app).steps.filter(
    (step) => 'kind' in step,
  ).length
  const recordings = [pauses.a, pauses.b].reduce<number>(
    (sum, pause) =>
      sum +
      ((ROUNDS * PER_ROUND) / 2) *
        (routeSeconds(plan, { kinds, pause }) + RECORDING_S),
    0,
  )
  const rehearsal = routeSeconds(plan) + commands * READS_S
  return Math.ceil(
    (START_S + INSTALLS * INSTALL_S + rehearsal + recordings) / 60,
  )
}

const purposeOf = (plan: Plan) => {
  const { builds, pauses } = plan
  if (plan.type === 'pause-check')
    return `whether the Finder lab app gives the same times with ${pauses.b} ms between commands as with ${pauses.a} ms. One build, at ${builds.a.commit}`
  const { changes, control } = plan
  const each = Object.entries(changes).map(([name, { gain, touches }]) => {
    const others = touches.filter((kind) => !gain.includes(kind))
    return `${name} makes ${gain.join(', ')} faster${others.length ? ` without making ${others.join(', ')} slower` : ''}`
  })
  return `whether, in the Finder lab app, ${each.join('; ')}. Build a is at ${builds.a.commit}, build b at ${builds.b.commit}. ${control} is the control`
}

function stepsOf(plan: Plan, tools: string, out: string, blocks: number) {
  const one = tools === plan.server
  const server = one ? 'CHECKOUT' : 'SERVER'
  const compareCommand = (command: string) =>
    `node CHECKOUT/packages/finder/phone-compare-run.ts ${command}`
  const more = blocks > 1
  const total = blocks * ROUNDS * PER_ROUND
  const run = compareCommand(
    `run IN/plan.json OUT ${server} --serial SERIAL${more ? ` --blocks ${blocks}` : ''}`,
  )
  const finish = compareCommand('finish IN/plan.json OUT')
  const apks = [
    ...new Map(
      Object.values(plan.builds).map(({ apk, sha256 }) => [apk, sha256]),
    ),
  ].map(([apk, sha256]) => `${apk} (sha256 ${sha256})`)
  return [
    [
      'before the session, without the phone:',
      `unzip plan.zip into a folder IN and put ${apks.join(' and ')} there, with those names.`,
      `Have a checkout CHECKOUT of YgorPerez/filmes at ${tools}, with its dependencies installed.`,
      one
        ? ''
        : `Have another, SERVER, at ${plan.server}, with its dependencies installed.`,
      `In ${server} run: pnpm --filter frontend build.`,
      more
        ? `OUT is the folder ${out}, kept on this machine with the recordings already made: if it is not there, return the request.`
        : `OUT is a new folder named ${out}.`,
      `Run: ${compareCommand(`check IN/plan.json OUT ${server}`)}. It checks the plan, the APKs and that the server starts. If any of this fails, return the request without opening a session`,
    ]
      .filter(Boolean)
      .join(' '),
    `in the session, with the screen on and unlocked and nobody touching the phone, run: ${run}. It starts the server, installs the lab app in place, rehearses once, makes the recordings that are missing of ${total} and frees the phone. Run nothing heavy on this machine meanwhile. Code 0: all recorded`,
    `if run ends with code 4, it stopped: keep the folder OUT/stopped-…, if there is one, and do what it printed. That is one of these. "${NEXT.failed}" "${NEXT.again}" "${NEXT.unreadable}" Here \`run\` is the command above and \`finish\` the one of the next step; a request is returned with the line that begins with STOPPED and OUT/send. Code 5 is an error before the recordings: return the request with its message`,
    `with the phone free, run: ${finish}. If it ends with code 4, a video could not be used: do what it printed, as for run, and then finish`,
    `for each line of the verdict that says "nobody looked at a page that differs", such as "1-b-2 #14 open-list", watch that command in OUT/1-b-2/screen.mp4 (14 is its "mark trial" in plan.txt there) beside the same command in OUT/0-a-1/screen.mp4. Right is the same page at the same place, even if a picture had not arrived. Record it with: ${compareCommand('look OUT 1-b-2 14 right "what you saw"')}, or wrong in place of right`,
    `run finish again. Code 0: passed; 1: something failed; 2: something is unproven. Each of them is a result: make no recording again because of it. Send only OUT/send. Videos, stills and logs stay on this machine. Keep OUT: more recordings may be asked for`,
  ]
}

/** The package of a written plan. With `blocks`, the request goes on with a
 * comparison that already has all the blocks but the last. */
export function packageOf(written: unknown, machine: Machine, blocks = 1) {
  readBlocks(blocks)
  if (typeof written !== 'object' || written === null)
    throw new Error('the plan is not an object')
  const { plan: completed, apks } = complete(written as Written, machine)
  const plan = readPlan(completed)
  const ticket = /^filmes#(\d+)$/.exec(plan.ticket ?? '')?.[1]
  if (!ticket) throw new Error('the plan has no ticket, such as filmes#6352')
  // Another Finder on the phone has real people in it.
  if (plan.app !== LAB_PACKAGE)
    throw new Error(`only the lab app goes to the queue, ${LAB_PACKAGE}`)
  const id = createHash('sha256').update(JSON.stringify(plan)).digest('hex')
  const out = `phone-compare-${id.slice(0, 8)}`
  return {
    plan: completed,
    apks,
    request: {
      emulation: false,
      ticket: `filmes#${ticket}`,
      device: 'redmi',
      requester: `filmes, ticket ${ticket}`,
      purpose: purposeOf(plan),
      device_only_reason:
        "the question is milliseconds on the phone's own processor and screen, which neither a test nor an emulator gives",
      setup: 'finder lab, invented people, local server',
      apps: [plan.app],
      build: { apk_sha256: plan.builds.a.sha256 },
      minutes: minutesOf(plan),
      quiet: true,
      unbroken: true,
      steps: stepsOf(plan, machine.tools, out, blocks),
      measure: [
        'the files of OUT/send: verdict.txt, verdict.json and trials.json, with the response and the time at rest of each command',
        'passed if verdict.txt says passed for each change, or for the pause; failed and unproven are results too',
        'if run stopped: when, and the line it printed that begins with STOPPED',
      ],
    },
  }
}

/** A zip of one file, not compressed: the queue takes no bare JSON, and no
 * machine is sure to have a `zip`. */
export function zipOf(name: string, text: string) {
  const [path, data] = [Buffer.from(name), Buffer.from(text)]
  const about = Buffer.alloc(26)
  about.writeUInt16LE(20, 0) // the version that reads it
  about.writeUInt16LE(0x21, 8) // 1980-01-01, so the same plan is the same zip
  about.writeUInt32LE(crc32(data), 10)
  about.writeUInt32LE(data.length, 14)
  about.writeUInt32LE(data.length, 18)
  about.writeUInt16LE(path.length, 22)
  const local = Buffer.concat([Buffer.from('PK\x03\x04'), about, path, data])
  const entry = Buffer.concat([
    Buffer.from('PK\x01\x02\x14\x00'),
    about,
    Buffer.alloc(14),
    path,
  ])
  const end = Buffer.alloc(22)
  end.write('PK\x05\x06')
  end.writeUInt16LE(1, 8)
  end.writeUInt16LE(1, 10)
  end.writeUInt32LE(entry.length, 12)
  end.writeUInt32LE(local.length, 16)
  return Buffer.concat([local, entry, end])
}
