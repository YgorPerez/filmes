// A comparison of two builds on the phone (#6350), without the phone: its plan
// and its verdict, by a rule fixed before the run. phone-compare-record.ts
// makes the recordings and reads them; phone-compare-run.ts is the command.
import { RECORDER_LIMIT_S } from './phone-latency.ts'
import margins from './phone-margins.json' with { type: 'json' }
import {
  MIN_PAUSE_MS,
  PAGE_KINDS,
  phoneRoute,
  type PageKind,
  type RouteChoice,
} from './phone-routes.ts'
import { phoneScreenPlan, planSeconds } from './phone-screen.ts'
import { againstB, stopText, type Stop } from './phone-stops.ts'

type Measure = 'response' | 'settled'
const perKind: Record<PageKind, Record<Measure, number>> = margins.kinds
const MARGINS: Record<string, Record<Measure, number>> = perKind
export type Arm = 'a' | 'b'

/** One block: each build twice, so a slow drift weighs the same on both. */
const ORDER: Arm[] = ['a', 'b', 'b', 'a']
export const ROUNDS = ORDER.length
export const PER_ROUND = 3
export const armOf = (round: number) => ORDER[round % ROUNDS]!

// The rule as published for devq 718. Two of its answers are meant: a gain of
// at least `GAIN_MS` that is above the margin passes, however near it is to
// either; and a kind under `SLOWER_MS` slower passes even where its margin is
// wider than that, so what such a row cannot show does not hold a change.
/** What a gain has to reach, and how far the control may move: a frame. */
const GAIN_MS = 16.7
/** How much slower a kind may get. */
const SLOWER_MS = 25
/** The share left out at each end of an average. */
const TRIM = 0.1
/** Left of the recorder's limit for a slow start and slow readings. */
const ROOM_S = 15

type Build = { apk: string; sha256: string; commit: string }
type Change = { gain: string[]; touches: string[] }
type Common = {
  /** Such as `filmes#6352`: whom the queue's request is for. */
  ticket?: string | undefined
  app: string
  profile: string
  /** The commit whose lab server answers both builds. */
  server: string
  /** How far Início scrolls to its second shelf, when not the route's own. */
  scroll?: number | undefined
  builds: Record<Arm, Build>
  kinds: string[]
}
/** Two builds, and what each change does. */
export type Comparison = Common & {
  type: 'comparison'
  /** Between commands, in ms; none is the route's own. */
  pauses: Record<Arm, number | undefined>
  /** By name, such as `#6325`. */
  changes: Record<string, Change>
  control: string
}
/** One build at the usual pause, as A, and at a shorter one, as B. */
export type PauseCheck = Common & {
  type: 'pause-check'
  pauses: Record<Arm, number>
}
export type Plan = Comparison | PauseCheck

/** Every field of a written plan. What is not here is not read, and does not
 * go to the queue. */
export const PLAN_FIELDS = [
  'ticket',
  'app',
  'profile',
  'server',
  'scroll',
  'builds',
  'changes',
  'control',
  'pause',
  'pauses',
  'kinds',
] as const
type Written = Partial<Record<(typeof PLAN_FIELDS)[number], unknown>>

/** How many blocks there are to be in all, or throws. */
export function readBlocks(given: unknown = 1) {
  const blocks = Number(given)
  if (!Number.isInteger(blocks) || blocks < 1)
    throw new Error('the blocks are how many of 12 recordings, in all')
  return blocks
}

/** About how long a route of the plan takes, in seconds. */
export function routeSeconds(
  { app, profile, scroll }: Pick<Common, 'app' | 'profile' | 'scroll'>,
  choice: RouteChoice = {},
) {
  // Where the targets are does not change how long it takes.
  const places = Array.from({ length: 999 }, () => ({ x: 1, y: 1 }))
  const { steps } = phoneRoute('pages', app, {
    asks: profile,
    scroll,
    ...choice,
  })
  return planSeconds(phoneScreenPlan(steps, places, app, undefined, profile))
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** Reads a plan, or throws with everything that is wrong in it. With `pauses`,
 * `[the usual, the shorter]`, and one build, it checks the shorter pause. */
export function readPlan(given: unknown): Plan {
  if (!isRecord(given)) throw new Error('the plan is not an object')
  const value: Written = given
  const wrong: string[] = []
  const text = (name: keyof Written) => {
    const found = value[name]
    if (typeof found === 'string' && found) return found
    wrong.push(`${name} is missing`)
    return ''
  }
  const kindsOf = (found: unknown, where: string) => {
    const list: unknown[] = Array.isArray(found) ? found : []
    for (const kind of list)
      if (!Object.hasOwn(MARGINS, String(kind)))
        wrong.push(`${where}: no kind ${String(kind)} with a margin`)
    return list.map(String)
  }
  const pauseOf = (found: unknown) => {
    if (found === undefined) return undefined
    if (typeof found === 'number' && found >= MIN_PAUSE_MS) return found
    wrong.push(`a pause is a number from ${MIN_PAUSE_MS} ms`)
    return undefined
  }
  const builds = isRecord(value.builds) ? value.builds : {}
  const buildOf = (arm: Arm): Build => {
    const found = builds[arm]
    const build = isRecord(found) ? found : {}
    if (!found) wrong.push(`build ${arm} is missing`)
    else {
      if (!build.apk) wrong.push(`build ${arm} has no apk`)
      if (!build.commit) wrong.push(`build ${arm} has no commit`)
      if (!/^[\da-f]{64}$/.test(String(build.sha256)))
        wrong.push(`build ${arm} has no sha256`)
    }
    return {
      apk: String(build.apk),
      sha256: String(build.sha256),
      commit: String(build.commit),
    }
  }
  const common = {
    ticket: typeof value.ticket === 'string' ? value.ticket : undefined,
    app: text('app'),
    profile: text('profile'),
    server: text('server'),
    scroll: typeof value.scroll === 'number' ? value.scroll : undefined,
  }
  const a = buildOf('a')
  let plan: Plan
  if (value.pauses !== undefined) {
    const pair: unknown[] = Array.isArray(value.pauses) ? value.pauses : []
    const [usual = 0, shorter = 0] = [pauseOf(pair[0]), pauseOf(pair[1])]
    if (!usual || !shorter || shorter >= usual)
      wrong.push('pauses are [the usual, the shorter], in ms')
    const kinds = kindsOf(value.kinds, 'kinds')
    plan = {
      type: 'pause-check',
      ...common,
      builds: { a, b: a },
      pauses: { a: usual, b: shorter },
      kinds: kinds.length ? kinds : PAGE_KINDS,
    }
  } else {
    const b = buildOf('b')
    if (a.sha256 === b.sha256) wrong.push('both builds are the same APK')
    const control = kindsOf([value.control], 'control')[0]!
    const pause = pauseOf(value.pause)
    const changes: Record<string, Change> = {}
    for (const [name, found] of Object.entries(
      isRecord(value.changes) ? value.changes : {},
    )) {
      const change = isRecord(found) ? found : {}
      const gain = kindsOf(change.gain, name)
      if (!gain.length) wrong.push(`${name} names no kind it makes faster`)
      const touches = [...new Set([...kindsOf(change.touches, name), ...gain])]
      if (touches.includes(control))
        wrong.push(`${name} can touch the control, ${control}`)
      changes[name] = { gain, touches }
    }
    if (!Object.keys(changes).length) wrong.push('there is no change to judge')
    plan = {
      type: 'comparison',
      ...common,
      builds: { a, b },
      pauses: { a: pause, b: pause },
      changes,
      control,
      kinds: [
        ...new Set([
          ...Object.values(changes).flatMap((each) => each.touches),
          control,
        ]),
      ],
    }
  }
  // A route cannot be timed for a plan that is wrong already.
  for (const pause of wrong.length ? [] : new Set(Object.values(plan.pauses))) {
    const seconds = routeSeconds(plan, { kinds: plan.kinds, pause })
    if (seconds > RECORDER_LIMIT_S - ROOM_S)
      wrong.push(
        `with a pause of ${pause} ms the route takes about ${Math.round(seconds)} s, and a video has at most ${RECORDER_LIMIT_S} s, ${ROOM_S} of them for a slow start`,
      )
  }
  if (wrong.length) throw new Error(`the plan is wrong:\n${wrong.join('\n')}`)
  return plan
}

/** One command of a recording, as `screen-analyze` judged it. */
export type Trial = {
  round: number
  arm: Arm
  recording: string
  index: number
  kind: string
  verdict: string
  response?: number
  settled?: number
}
/** A page that ended unlike the first recording's. Right is the same page at
 * the same place: a picture that had not arrived is right. */
export type PageLook = {
  recording: string
  arm: Arm
  index: number
  kind: string
  distance: number
  verdict: 'right' | 'wrong' | null
  why?: string
}
export type Verdict = 'passed' | 'failed' | 'unproven'
type Row = {
  kind: string
  measure: Measure
  a: number
  b: number
  margin: number
}
type Seen = {
  trials: Trial[]
  blocks: number
  looks: PageLook[]
  stops: Stop[]
}

const mean = (values: number[]) =>
  values.reduce((sum, each) => sum + each, 0) / values.length
/** In order; a command nobody answered took forever. */
const ordered = (trials: Trial[], measure: Measure) =>
  trials.map((each) => each[measure] ?? Infinity).sort((x, y) => x - y)
function trimmed(trials: Trial[], measure: Measure) {
  const values = ordered(trials, measure)
  const cut = Math.floor(values.length * TRIM)
  return mean(values.slice(cut, values.length - cut))
}
const median = (trials: Trial[], measure: Measure) => {
  const values = ordered(trials, measure)
  return values[Math.ceil(values.length / 2) - 1]!
}
const ms = (value: number) => `${value.toFixed(1)} ms`

/** The answer for each change, or for the shorter pause. The worst of its
 * parts is its verdict; `why` says each part that did not pass. */
export function judge(plan: Plan, { trials, blocks, looks, stops }: Seen) {
  const of = (arm: Arm, kind: string) =>
    trials.filter((each) => each.arm === arm && each.kind === kind)
  // The noise of an average falls with the root of what it averages.
  const row = (kind: string, measure: Measure): Row => ({
    kind,
    measure,
    a: trimmed(of('a', kind), measure),
    b: trimmed(of('b', kind), measure),
    margin: MARGINS[kind]![measure] / Math.sqrt(blocks),
  })
  /** Whether B's median of a measure is on one side of A's in every pair of
   * rounds. */
  const inEveryPair = (
    kind: string,
    measure: Measure,
    side: 'faster' | 'slower',
  ) =>
    Array.from({ length: blocks * 2 }, (_, pair) => {
      const first = Math.floor(pair / 2) * ROUNDS
      const [a, b] = pair % 2 ? [first + 3, first + 2] : [first, first + 1]
      const at = (round: number) =>
        median(
          trials.filter((each) => each.round === round && each.kind === kind),
          measure,
        )
      return side === 'faster' ? at(b) < at(a) : at(b) > at(a)
    }).every(Boolean)

  const answer = () => {
    const found: { verdict: Verdict; why: string }[] = []
    return {
      add: (verdict: Verdict, why: string) => void found.push({ verdict, why }),
      end: () => ({
        verdict: (['failed', 'unproven', 'passed'] as const).find(
          (each) =>
            each === 'passed' || found.some(({ verdict }) => verdict === each),
        )!,
        why: found.map((each) => each.why),
      }),
    }
  }
  type Answer = ReturnType<typeof answer>

  /** What B did, not how fast: it fails every change, because nobody knows yet
   * which of them did it. */
  const behaviour = (to: Answer, kinds: string[]) => {
    for (const each of stops)
      if (againstB(each, plan.kinds)) to.add('failed', stopText(each))
    for (const each of looks) {
      const name = `${each.recording} #${each.index} ${each.kind}`
      if (each.verdict === 'wrong' && each.arm === 'b')
        to.add('failed', `${name}: wrong page or place`)
      else if (each.verdict === null)
        to.add('unproven', `${name}: nobody looked at a page that differs`)
    }
    for (const each of trials) {
      if (each.verdict === 'answered') continue
      const name = `${each.recording} #${each.index} ${each.kind}`
      if (each.arm === 'b') to.add('failed', `${name}: ${each.verdict}`)
      else if (kinds.includes(each.kind))
        to.add('unproven', `${name}: ${each.verdict} in A`)
    }
    if (!blocks) to.add('unproven', 'there is no whole block')
  }

  const gained = (to: Answer, kind: string) => {
    const { a, b, margin } = row(kind, 'response')
    const gain = a - b
    const why = `${kind}: ${ms(gain)} faster, of ${ms(GAIN_MS)}, with a margin of ${ms(margin)}`
    if (gain < GAIN_MS - margin) to.add('failed', why)
    else if (!(gain >= Math.max(GAIN_MS, margin))) to.add('unproven', why)
    else if (!inEveryPair(kind, 'response', 'faster'))
      to.add('unproven', `${kind}: not faster in every pair of rounds`)
  }
  const notSlower = (to: Answer, kind: string, measure: Measure) => {
    const { a, b, margin } = row(kind, measure)
    const slower = b - a
    if (slower <= SLOWER_MS) return
    to.add(
      slower > SLOWER_MS + margin && inEveryPair(kind, measure, 'slower')
        ? 'failed'
        : 'unproven',
      `${kind}, ${measure}: ${ms(slower)} slower, of at most ${ms(SLOWER_MS)}, with a margin of ${ms(margin)}`,
    )
  }

  const measures = ['response', 'settled'] as const
  const answers: Record<string, { verdict: Verdict; why: string[] }> = {}
  if (plan.type === 'comparison')
    for (const [name, { gain, touches }] of Object.entries(plan.changes)) {
      const to = answer()
      behaviour(to, [...touches, plan.control])
      if (blocks) {
        const control = row(plan.control, 'response')
        const moved = control.b - control.a
        // The phone changed between the builds: no time of this run counts.
        if (Math.abs(moved) > Math.max(GAIN_MS, control.margin))
          to.add('unproven', `the control, ${control.kind}, moved ${ms(moved)}`)
        else {
          for (const kind of gain) gained(to, kind)
          for (const kind of touches)
            for (const measure of measures) notSlower(to, kind, measure)
        }
      }
      answers[name] = to.end()
    }
  else {
    const to = answer()
    behaviour(to, plan.kinds)
    for (const kind of blocks ? plan.kinds : [])
      for (const measure of measures) {
        const { a, b, margin } = row(kind, measure)
        if (Math.abs(b - a) > margin)
          to.add(
            inEveryPair(kind, measure, b > a ? 'slower' : 'faster')
              ? 'failed'
              : 'unproven',
            `${kind}, ${measure}: ${ms(b - a)} apart, with a margin of ${ms(margin)}`,
          )
      }
    answers[`${plan.pauses.b} ms`] = to.end()
  }
  return {
    blocks,
    answers,
    rows: blocks
      ? plan.kinds.flatMap((kind) => measures.map((each) => row(kind, each)))
      : [],
  }
}

/** The result as the keeper sends it back. */
export function verdictText({
  blocks,
  answers,
  rows,
}: ReturnType<typeof judge>) {
  return [
    `Recordings judged: ${blocks * ROUNDS * PER_ROUND}`,
    ...Object.entries(answers).flatMap(([name, { verdict, why }]) => [
      `${name}: ${verdict}`,
      ...why.map((each) => `  - ${each}`),
    ]),
    '',
    '| Kind | Measure | A | B | B - A | Margin |',
    '| --- | --- | ---: | ---: | ---: | ---: |',
    ...rows.map(
      ({ kind, measure, a, b, margin }) =>
        `| ${[kind, measure, ...[a, b, b - a, margin].map((each) => each.toFixed(1))].join(' | ')} |`,
    ),
    '',
  ].join('\n')
}
