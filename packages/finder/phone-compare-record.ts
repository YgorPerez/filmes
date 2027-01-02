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
  armIn,
  armOf,
  judge,
  PER_ROUND,
  ROUNDS,
  verdictText,
  type Arm,
  type Look,
  type Plan,
  type Stop,
  type Trial,
} from './phone-compare.ts'
import { SQUARE, squareDistance } from './phone-screen.ts'
import { SAME } from './tv-latency.ts'

export type Phone = {
  start: () => Promise<void>
  install: (arm: Arm) => Promise<void>
  /** Walks the route and keeps its places: one walk serves both builds. */
  rehearse: (places: string) => Promise<void>
  record: (folder: string, places: string, arm: Arm) => Promise<void>
  onLastPage: () => Promise<boolean>
  evidence: (folder: string) => Promise<void>
  release: () => Promise<void>
}
/** What a tool says when a page did not open, at the start of its error. */
const NOT_OPEN = /^PAGE-NOT-OPEN/

const readJson = <T>(file: string, otherwise: T): T =>
  existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as T) : otherwise
const writeJson = (file: string, value: unknown) =>
  writeFileSync(file, JSON.stringify(value, null, 1))
const stamp = () => new Date().toISOString().replaceAll(':', '-')

const blockOf = (block: number) =>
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

/** Makes what is missing of `blocks` blocks. What it returns is why it
 * stopped, if it did. */
export async function record(
  plan: Plan,
  out: string,
  phone: Phone,
  blocks = 1,
): Promise<Stop | undefined> {
  keepPlan(plan, out)
  const stopsFile = join(out, 'stops.json')
  const stops = readJson<Stop[]>(stopsFile, [])
  const final = stops.find((each) => each.page && armIn(each.recording) === 'b')
  if (final) return final
  const missing = Array.from({ length: blocks }, (_, at) => blockOf(at))
    .flat()
    .filter(({ name }) => !isDone(out, name))
  if (!missing.length) return undefined
  const places = join(out, 'places')
  let doing = missing[0]!.name
  let page = false
  try {
    await phone.start()
    let installed: Arm | undefined
    for (const { arm, name } of missing) {
      doing = name
      if (installed !== arm) await phone.install(arm)
      // Also warms the server, which starts cold with each run.
      if (!installed) await phone.rehearse(places)
      installed = arm
      const folder = join(out, name)
      if (existsSync(folder)) renameSync(folder, `${folder}.cut-${stamp()}`)
      await phone.record(folder, places, arm)
      const made = ['plan.txt', 'run.txt'].map((file) =>
        marked(join(folder, file)).join(),
      )
      if (made[0] !== made[1] || !statSync(join(folder, 'screen.mp4')).size)
        throw new Error('the recording did not reach the end of the route')
      if (!(await phone.onLastPage())) {
        page = true
        throw new Error('the route ended on another page')
      }
      writeJson(join(folder, DONE), { at: new Date().toISOString() })
    }
    return undefined
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error)
    page ||= NOT_OPEN.test(why)
    const stop = {
      at: new Date().toISOString(),
      recording: doing,
      page,
      why,
      next:
        page && armIn(doing) === 'b'
          ? 'Build B failed: do not run again. `finish` gives the verdict.'
          : 'Fix the cause and give the same `run` again: it goes on from this recording. If it stops twice for the same cause, `finish` and return the request.',
    }
    writeJson(stopsFile, [...stops, stop])
    const evidence = join(out, `stopped-${stamp()}`)
    mkdirSync(evidence)
    await phone.evidence(evidence)
    return stop
  } finally {
    await phone.release()
  }
}

type Results = { trials: Omit<Trial, 'round' | 'arm' | 'recording'>[] }

/** Reads one recording and compares the page each command ended on with that
 * of the first recording. False when a command is outside the video: the
 * recording is put aside, to be made again. */
function readRecording(
  out: string,
  name: string,
  looks: Look[],
  analyze: (folder: string) => void,
) {
  const folder = join(out, name)
  const stillsFile = join(folder, 'stills.gray')
  const resultsFile = join(folder, 'results.json')
  if (!existsSync(resultsFile)) analyze(folder)
  const { trials } = readJson<Results>(resultsFile, { trials: [] })
  if (
    trials.map((each) => each.kind).join() !==
      marked(join(folder, 'plan.txt')).join() ||
    trials.some((each) => each.verdict === 'unrecorded')
  ) {
    renameSync(folder, `${folder}.cut-${stamp()}`)
    return false
  }
  if (!existsSync(stillsFile)) return true
  const size = SQUARE * SQUARE
  const stills = readFileSync(stillsFile)
  const found = trials.flatMap(({ index, kind }, at): Look[] => {
    // Three of each command: before it, at its response and at its end.
    const end = stills.subarray((at * 3 + 2) * size, (at * 3 + 3) * size)
    const reference = join(out, 'places', `${kind}.gray`)
    if (!existsSync(reference)) writeFileSync(reference, end)
    const distance = squareDistance(end, readFileSync(reference), 'page')
    return distance > SAME
      ? [{ recording: name, index, kind, distance, verdict: null }]
      : []
  })
  const others = looks.filter((each) => each.recording !== name)
  looks.splice(0, looks.length, ...others, ...found)
  writeJson(join(out, 'looks.json'), looks)
  rmSync(stillsFile)
  return true
}

/** Judges the whole blocks there are, with the phone free, and writes in
 * `send` what may leave this machine: numbers, never a picture. */
export function finish(
  plan: Plan,
  out: string,
  analyze: (folder: string) => void,
) {
  keepPlan(plan, out)
  mkdirSync(join(out, 'places'), { recursive: true })
  const looks = readJson<Look[]>(join(out, 'looks.json'), [])
  const stops = readJson<Stop[]>(join(out, 'stops.json'), [])
  const trials: Trial[] = []
  let blocks = 0
  for (; ; blocks++) {
    const block = blockOf(blocks)
    if (!block.every(({ name }) => isDone(out, name))) break
    // All of them, so that one run makes every missing recording.
    const whole = block.filter(({ name }) =>
      readRecording(out, name, looks, analyze),
    )
    if (whole.length < block.length) break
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
  const judged = looks.filter((look) =>
    trials.some((each) => each.recording === look.recording),
  )
  const result = judge(plan, { trials, blocks, looks: judged, stops })
  const send = join(out, 'send')
  mkdirSync(send, { recursive: true })
  writeJson(join(send, 'trials.json'), trials)
  writeJson(join(send, 'verdict.json'), { ...result, looks: judged, stops })
  writeFileSync(join(send, 'verdict.txt'), verdictText(result))
  return result
}

/** What someone saw in the video of a command whose page differs. */
export function look(
  out: string,
  recording: string,
  index: number,
  verdict: 'right' | 'wrong',
  why: string,
) {
  const file = join(out, 'looks.json')
  const looks = readJson<Look[]>(file, [])
  const found = looks.find(
    (each) => each.recording === recording && each.index === index,
  )
  if (!found)
    throw new Error(`no page waits for a look at ${recording} #${index}`)
  Object.assign(found, { verdict, why })
  writeJson(file, looks)
}
