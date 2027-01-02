// Makes the recordings of a comparison, goes on from where it stopped, and
// reads them once the phone is free (#6350). Everything it knows is in the
// folder `out`; the phone comes from phone-compare-run.ts.
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import {
  armOf,
  judge,
  PER_ROUND,
  ROUNDS,
  verdictText,
  type Arm,
  type PageLook,
  type Plan,
  type Trial,
} from './phone-compare.ts'
import { phoneRoute } from './phone-routes.ts'
import { SQUARE, squareDistance } from './phone-screen.ts'
import {
  againstB,
  codeOf,
  lastWord,
  missed,
  readReason,
  sentStop,
  stopError,
  withNext,
  type Reason,
  type Stop,
} from './phone-stops.ts'
import { SAME } from './tv-latency.ts'

export type Phone = {
  start: () => Promise<void>
  install: (arm: Arm) => Promise<void>
  /** Walks the route and keeps its places: one walk serves both builds. */
  rehearse: (places: string) => Promise<void>
  record: (folder: string, places: string, arm: Arm) => Promise<void>
  /** A dump of the screen; none when it could not be read. */
  screen: () => string | undefined
  /** Whether the app stopped since the last recording or install began. */
  appDied: () => boolean
  wait: (ms: number) => Promise<void>
  evidence: (folder: string) => Promise<void>
  release: () => Promise<void>
}
/** A dump can fail, and something can pass over the page: the last page is
 * read this many times before it is not the one expected. */
const LAST_PAGE_READS = 5
const LAST_PAGE_EVERY_MS = 1000

const readJson = <T>(file: string, otherwise: T): T =>
  existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as T) : otherwise
const writeJson = (file: string, value: unknown) =>
  writeFileSync(file, JSON.stringify(value, null, 1))
const stamp = () => new Date().toISOString().replaceAll(':', '-')

/** A recording to make: its folder, and the round and the build it is of. */
type Recording = { name: string; round: number; arm: Arm }
const blockOf = (block: number): Recording[] =>
  Array.from({ length: ROUNDS * PER_ROUND }, (_, at) => {
    const round = block * ROUNDS + Math.floor(at / PER_ROUND)
    const arm = armOf(round)
    return { round, arm, name: `${round}-${arm}-${(at % PER_ROUND) + 1}` }
  })
/** Written when a recording has been checked: it is never made again. */
const DONE = 'done.json'
const isDone = (out: string, name: string) => existsSync(join(out, name, DONE))

/** The rule is fixed before the run: the plan of `out` is the first one. */
function keepPlan(plan: Plan, out: string) {
  mkdirSync(out, { recursive: true })
  const file = join(out, 'plan.json')
  const text = JSON.stringify(plan, null, 1)
  const begun = blockOf(0).some(({ name }) => isDone(out, name))
  if (begun && readFileSync(file, 'utf8') !== text)
    throw new Error(
      'the plan changed after the first recording: use a new folder',
    )
  writeFileSync(file, text)
}

/** The kinds of the commands a script or its log has, in order. */
const marked = (file: string) =>
  [...readFileSync(file, 'utf8').matchAll(/^mark trial \d+ (\S+)/gm)]
    .map((each) => each[1]!)
    .filter((kind) => kind !== 'setup')

/** Throws when the route did not end on the page it should. */
async function checkLastPage(plan: Plan, phone: Phone) {
  const { end } = phoneRoute('pages', plan.app, { kinds: plan.kinds })
  let dump: string | undefined
  for (let read = 0; read < LAST_PAGE_READS; read++) {
    if (read) await phone.wait(LAST_PAGE_EVERY_MS)
    dump = phone.screen()
    if (dump && end?.test(dump)) return
  }
  throw stopError(
    missed(dump, plan.app, phone.appDied, 'wrong-page'),
    `the last page, read ${LAST_PAGE_READS} times`,
  )
}

/** Keeps why a step of a recording failed, with what to do next. */
function keepStop(
  plan: Plan,
  out: string,
  { name, arm }: Recording,
  error: unknown,
  reason?: Reason,
) {
  const file = join(out, 'stops.json')
  const stops = readJson<Stop[]>(file, [])
  const why = error instanceof Error ? error.message : String(error)
  const stop = withNext(
    {
      at: new Date().toISOString(),
      recording: name,
      arm,
      ...(reason ? { reason } : readReason(why)),
      code: codeOf(error),
      why,
    },
    stops,
    plan.kinds,
  )
  writeJson(file, [...stops, stop])
  return stop
}

/** Makes what is missing of `blocks` blocks. What it returns is why it
 * stopped, if it did. However it ends, `interrupted` included, the phone is
 * released first. */
export async function record(
  plan: Plan,
  out: string,
  phone: Phone,
  blocks = 1,
  interrupted?: AbortSignal,
): Promise<Stop | undefined> {
  keepPlan(plan, out)
  const stops = readJson<Stop[]>(join(out, 'stops.json'), [])
  const last = lastWord(stops, plan.kinds)
  if (last) return last
  const missing = Array.from({ length: blocks }, (_, at) => blockOf(at))
    .flat()
    .filter(({ name }) => !isDone(out, name))
  if (!missing.length) return undefined
  const places = join(out, 'places')
  let doing = missing[0]!
  try {
    await phone.start()
    interrupted?.throwIfAborted()
    let installed: Arm | undefined
    for (const recording of missing) {
      const { arm, name } = recording
      doing = recording
      if (installed !== arm) await phone.install(arm)
      interrupted?.throwIfAborted()
      // Also warms the server, which starts cold with each run.
      if (!installed) await phone.rehearse(places)
      installed = arm
      interrupted?.throwIfAborted()
      const folder = join(out, name)
      if (existsSync(folder)) renameSync(folder, `${folder}.cut-${stamp()}`)
      await phone.record(folder, places, arm)
      const made = ['plan.txt', 'run.txt'].map((file) =>
        marked(join(folder, file)).join(),
      )
      if (made[0] !== made[1] || !statSync(join(folder, 'screen.mp4')).size)
        throw stopError('recording-cut', 'its log or its video is short')
      await checkLastPage(plan, phone)
      writeJson(join(folder, DONE), { at: new Date().toISOString() })
      interrupted?.throwIfAborted()
    }
    return undefined
  } catch (error) {
    if (interrupted?.aborted)
      return keepStop(plan, out, doing, error, 'interrupted')
    const stop = keepStop(plan, out, doing, error)
    const evidence = join(out, `stopped-${stamp()}`)
    mkdirSync(evidence, { recursive: true })
    await phone.evidence(evidence)
    return stop
  } finally {
    await phone.release()
  }
}

type Analyze = (folder: string) => void | Promise<void>
type Results = { trials: Omit<Trial, 'round' | 'arm' | 'recording'>[] }

/** Reads one recording and compares the page each command ended on with that
 * of the first recording. Throws when its video cannot be used. */
async function readRecording(
  out: string,
  { name, arm }: Recording,
  looks: PageLook[],
  analyze: Analyze,
) {
  const folder = join(out, name)
  const stillsFile = join(folder, 'stills.gray')
  const resultsFile = join(folder, 'results.json')
  if (!existsSync(resultsFile)) await analyze(folder)
  const { trials } = readJson<Results>(resultsFile, { trials: [] })
  if (
    trials.map((each) => each.kind).join() !==
      marked(join(folder, 'plan.txt')).join() ||
    trials.some((each) => each.verdict === 'unrecorded')
  )
    throw stopError('video-short', 'a command is outside the video')
  if (!existsSync(stillsFile)) return
  const size = SQUARE * SQUARE
  const stills = readFileSync(stillsFile)
  const found = trials.flatMap(({ index, kind }, at): PageLook[] => {
    // Three of each command: before it, at its response and at its end.
    const end = stills.subarray((at * 3 + 2) * size, (at * 3 + 3) * size)
    const reference = join(out, 'places', `${kind}.gray`)
    if (!existsSync(reference)) writeFileSync(reference, end)
    const distance = squareDistance(end, readFileSync(reference), 'page')
    return distance > SAME
      ? [{ recording: name, arm, index, kind, distance, verdict: null }]
      : []
  })
  const others = looks.filter((each) => each.recording !== name)
  looks.splice(0, looks.length, ...others, ...found)
  writeJson(join(out, 'looks.json'), looks)
  rmSync(stillsFile)
}

/** Judges the whole blocks there are, with the phone free, and writes in
 * `send` what may leave this machine: numbers, never a picture or the text of
 * an error. A recording whose video cannot be used is put aside for `run` to
 * make again, and `stop` says so. */
export async function finish(plan: Plan, out: string, analyze: Analyze) {
  keepPlan(plan, out)
  mkdirSync(join(out, 'places'), { recursive: true })
  const looks = readJson<PageLook[]>(join(out, 'looks.json'), [])
  const trials: Trial[] = []
  let unread: Stop | undefined
  let blocks = 0
  for (; ; blocks++) {
    const block = blockOf(blocks)
    if (!block.every(({ name }) => isDone(out, name))) break
    // All of them, so that one run makes every missing recording.
    let whole = true
    for (const recording of block)
      try {
        await readRecording(out, recording, looks, analyze)
      } catch (error) {
        // Anything else is this machine's fault, such as no ffmpeg: recording
        // again would not help.
        if (!(error instanceof Error && error.message.startsWith('video-')))
          throw error
        const folder = join(out, recording.name)
        renameSync(folder, `${folder}.cut-${stamp()}`)
        unread = keepStop(plan, out, recording, error)
        whole = false
      }
    if (!whole) break
    for (const { round, arm, name } of block)
      for (const {
        index,
        kind,
        verdict,
        response,
        settled,
      } of readJson<Results>(join(out, name, 'results.json'), { trials: [] })
        .trials)
        trials.push({
          round,
          arm,
          recording: name,
          index,
          kind,
          verdict,
          response,
          settled,
        })
  }
  const stops = readJson<Stop[]>(join(out, 'stops.json'), [])
  const judged = looks.filter(({ recording }) =>
    trials.some((each) => each.recording === recording),
  )
  const result = judge(plan, { trials, blocks, looks: judged, stops })
  const send = join(out, 'send')
  mkdirSync(send, { recursive: true })
  writeJson(join(send, 'trials.json'), trials)
  writeJson(join(send, 'verdict.json'), {
    ...result,
    looks: judged,
    stops: stops.map(sentStop),
  })
  writeFileSync(join(send, 'verdict.txt'), verdictText(result))
  const last = lastWord(stops, plan.kinds)
  // A B that failed is a verdict, and needs no other recording.
  const stop = last && againstB(last, plan.kinds) ? undefined : (last ?? unread)
  return { ...result, stop }
}

/** Keeps what someone saw in the video of a command whose page differs. */
export function decideLook(
  out: string,
  recording: string,
  index: number,
  verdict: 'right' | 'wrong',
  why: string,
) {
  const file = join(out, 'looks.json')
  const looks = readJson<PageLook[]>(file, [])
  const found = looks.find(
    (each) => each.recording === recording && each.index === index,
  )
  if (!found)
    throw new Error(`no page waits for a look at ${recording} #${index}`)
  Object.assign(found, { verdict, why })
  writeJson(file, looks)
}
