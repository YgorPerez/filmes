// Where the time of an arrow goes on the Fire Stick's Início (#4409): the
// key, the UI thread, the JavaScript thread and the RenderThread, from one
// system trace (atrace) of a launch. The device side is the `trace` command
// of tv-latency-run.ts; this file holds what can be proved without a device.
// The procedure and its findings are in
// docs/research/2026-12-27-tv-focus-trace.md.

const KEYS = { down: 20, left: 21, right: 22, select: 23 } as const
type KeyName = keyof typeof KEYS

/** A remote's press (#4350: a median of 42 ms). */
const PRESS_MS = 45
/** From one key down to the next, by pace. Slow taps leave the page still
 * past `REST_MS` (home-rest.ts), so its rest work starts between them; quick
 * ones come after `CARD_REST_MS` (home-place.ts), so each card still opens. */
const PACE_MS = { slow: 1500, quick: 300, rapid: 150 } as const
const STARTUP_MS = 8000
const SETTLE_MS = 1500

/** The key presser's script for one traced launch, from the profile picker
 * with the profile focused: the first arrow, then four taps each way on the
 * second row, or `shelf` rows down, at each pace. No dump in between, which
 * would load the device. */
export function tracePlan({ shelf = 1 } = {}) {
  const lines = ['clock']
  let index = 0
  const press = (kind: string, key: KeyName, gap: number) =>
    lines.push(
      `mark trial ${index++} ${kind} ${key}`,
      `down ${KEYS[key]}`,
      `wait ${PRESS_MS}`,
      `up ${KEYS[key]}`,
      `wait ${gap - PRESS_MS}`,
    )
  press('startup', 'select', STARTUP_MS)
  press('first', 'right', SETTLE_MS)
  press('tap', 'left', SETTLE_MS)
  for (let passed = 1; passed < shelf; passed++) press('way', 'down', SETTLE_MS)
  press('vertical', 'down', SETTLE_MS)
  for (const [pace, gap] of Object.entries(PACE_MS))
    for (const key of ['right', 'left'] as const)
      for (let step = 0; step < 4; step++)
        press(pace, key, step === 3 ? SETTLE_MS : gap)
  lines.push('clock')
  return lines.join('\n') + '\n'
}

/** A section a thread wrote (`Trace.beginSection` and its end), in ms on the
 * trace's clock. `pid`: the process it names; `depth`: how many it is in. */
export type Slice = {
  name: string
  from: number
  to: number
  pid: number
  depth: number
}

type Span = [number, number]

export type SystemTrace = {
  /** Each thread's name, as the scheduler last called it. */
  names: Map<number, string>
  /** When each thread was on a CPU. */
  running: Map<number, Span[]>
  /** When each thread was ready and waited for a CPU: from its wakeup, or
   * from being preempted, to the CPU. */
  runnable: Map<number, Span[]>
  slices: Map<number, Slice[]>
  /** Where each process began to deliver an input event to its window. */
  inputs: { pid: number; at: number }[]
}

const LINE =
  /^\s*.*?-(\d+)\s+\(\s*[-\d]+\)\s+\[(\d+)\]\s+\S+\s+(\d+)\.(\d+):\s+(\w+):\s+(.*)$/
const SWITCH =
  /prev_comm=(.*) prev_pid=(\d+) prev_prio=\d+ prev_state=(\S+) ==> next_comm=(.*) next_pid=(\d+)/
const WAKEUP = /comm=(.*) pid=(\d+) prio/

function add<T>(map: Map<number, T[]>, key: number, value: T) {
  const list = map.get(key)
  if (list) list.push(value)
  else map.set(key, [value])
}

/** Reads `atrace` text: the scheduler's switches and wakeups, and the
 * sections the app and the system wrote. */
export function readTrace(text: string): SystemTrace {
  const trace: SystemTrace = {
    names: new Map(),
    running: new Map(),
    runnable: new Map(),
    slices: new Map(),
    inputs: [],
  }
  const onCpu = new Map<string, { tid: number; from: number }>()
  const ready = new Map<number, number>()
  const open = new Map<number, Omit<Slice, 'to' | 'depth'>[]>()
  for (const line of text.split('\n')) {
    const parts = LINE.exec(line)
    if (!parts) continue
    const [
      ,
      thread,
      cpu = '',
      seconds = '',
      fraction = '',
      event,
      payload = '',
    ] = parts
    const tid = Number(thread)
    // In ms, without the float error of seconds times 1000.
    const at = Number(seconds) * 1000 + Number(fraction.padEnd(6, '0')) / 1000
    if (event === 'sched_switch') {
      const fields = SWITCH.exec(payload)
      if (!fields) continue
      const [, prevName = '', prev, state = '', nextName = '', next] = fields
      const from = Number(prev)
      const to = Number(next)
      trace.names.set(from, prevName)
      trace.names.set(to, nextName)
      const was = onCpu.get(cpu)
      if (was?.tid === from) add(trace.running, from, [was.from, at] as Span)
      if (state.startsWith('R')) ready.set(from, at)
      const since = ready.get(to)
      if (since !== undefined) {
        add(trace.runnable, to, [since, at] as Span)
        ready.delete(to)
      }
      onCpu.set(cpu, { tid: to, from: at })
    } else if (event === 'sched_wakeup') {
      const fields = WAKEUP.exec(payload)
      if (!fields) continue
      const woken = Number(fields[2])
      trace.names.set(woken, fields[1] ?? '')
      if (!ready.has(woken)) ready.set(woken, at)
    } else if (event === 'tracing_mark_write') {
      const [kind, pid = '', name = '', ...rest] = payload.split('|')
      if (kind === 'B') {
        const list = open.get(tid) ?? []
        list.push({
          name: [name, ...rest].join('|'),
          from: at,
          pid: Number(pid),
        })
        open.set(tid, list)
      } else if (kind === 'E') {
        const list = open.get(tid)
        const begun = list?.pop()
        if (begun && list)
          add(trace.slices, tid, { ...begun, to: at, depth: list.length })
      } else if (kind === 'S' && name === 'deliverInputEvent')
        trace.inputs.push({ pid: Number(pid), at })
    }
  }
  return trace
}

const overlap = (spans: Span[] | undefined, from: number, to: number) =>
  (spans ?? []).reduce(
    (sum, [start, end]) =>
      sum + Math.max(0, Math.min(end, to) - Math.max(start, from)),
    0,
  )

const round = (ms: number) => Math.round(ms * 10) / 10

/** The app's threads: the UI thread is the process itself; the RenderThread
 * writes sections for it; of the JavaScript threads near it, the busiest. */
export function appThreads(trace: SystemTrace, pid: number) {
  const named = (name: string) =>
    [...trace.names]
      .filter(([tid, each]) => each === name && tid > pid && tid < pid + 2000)
      .map(([tid]) => tid)
  const busiest = (tids: number[]) =>
    tids.sort(
      (a, b) =>
        (trace.running.get(b)?.length ?? 0) -
        (trace.running.get(a)?.length ?? 0),
    )[0]
  return {
    ui: pid,
    render: named('RenderThread').find((tid) =>
      trace.slices.get(tid)?.some((each) => each.pid === pid),
    ),
    js: busiest(named('mqt_v_js')),
    jit: busiest(named('Jit thread pool')),
  }
}

/** How far the app delivered the key from where the presser says it sent it,
 * at most: further, the delivery is of another key. */
const DISPATCH_MS = 10

/** Where one tap's time went, in ms from its key down (`at`, on the trace's
 * clock) up to `until`, the next key. The stages the trace cannot see (the
 * ring and the picture on the screen) are tv-latency.ts's. */
export function tapStages(
  trace: SystemTrace,
  pid: number,
  { at, until }: { at: number; until: number },
) {
  const threads = appThreads(trace, pid)
  const ui = [...(trace.slices.get(pid) ?? [])].sort((a, b) => a.from - b.from)
  const draws = (trace.slices.get(threads.render ?? -1) ?? [])
    .filter((each) => each.name === 'DrawFrame')
    .sort((a, b) => a.from - b.from)
  const frames = ui.filter((each) => each.name === 'Choreographer#doFrame')
  const after = (time: number | undefined) =>
    time === undefined ? undefined : round(time - at)
  const dispatch = trace.inputs.find(
    (each) => each.pid === pid && Math.abs(each.at - at) <= DISPATCH_MS,
  )?.at
  const nativeFrame = frames.find(
    (each) => each.from >= (dispatch ?? at) && each.from < until,
  )
  const focus = ui.find(
    (each) =>
      each.from >= at - DISPATCH_MS &&
      each.from < until &&
      each.name.includes("receiveEvent('topFocus')"),
  )
  const mount =
    focus &&
    ui.find(
      (each) =>
        each.from >= focus.from &&
        each.from < until &&
        each.name.startsWith('MountItemDispatcher::mountViews mountItems'),
    )
  const frame =
    mount &&
    frames.find((each) => each.from <= mount.from && each.to >= mount.to)
  const drawn =
    frame &&
    draws.find((each) => each.from >= frame.to - 1 && each.from < until)
  const end = drawn?.to ?? until
  const starts = draws
    .filter((each) => each.from >= at && each.from <= end)
    .map((each) => each.from)
  const gaps = starts.slice(1).map((start, index) => start - starts[index]!)
  const js =
    focus && mount && threads.js !== undefined
      ? (() => {
          const running = overlap(
            trace.running.get(threads.js),
            focus.from,
            mount.from,
          )
          const runnable = overlap(
            trace.runnable.get(threads.js),
            focus.from,
            mount.from,
          )
          return {
            running: round(running),
            runnable: round(runnable),
            blocked: round(mount.from - focus.from - running - runnable),
          }
        })()
      : undefined
  return {
    dispatched: after(dispatch),
    nativeFrame: after(nativeFrame?.from),
    focusEvent: after(focus?.from),
    mount: after(mount?.from),
    mountFrame: frame && {
      start: round(frame.from - at),
      length: round(frame.to - frame.from),
      uiCpu: round(overlap(trace.running.get(pid), frame.from, frame.to)),
    },
    drawn: after(drawn?.to),
    js,
    jit: round(overlap(trace.running.get(threads.jit ?? -1), at, end)),
    longestGap: gaps.length > 0 ? round(Math.max(...gaps)) : undefined,
  }
}

/** The CPU of each frame the app began in the windows: the UI thread's time
 * on a CPU in its `doFrame`, plus the RenderThread's in the `DrawFrame` that
 * follows it (#4403's method). Scheduled time, not elapsed: a cost proxy,
 * with neither the GPU nor the JavaScript in it. */
export function frameCosts(
  trace: SystemTrace,
  pid: number,
  windows: { at: number; until: number }[],
) {
  const { render } = appThreads(trace, pid)
  const frames = (trace.slices.get(pid) ?? [])
    .filter((each) => each.name === 'Choreographer#doFrame')
    .sort((a, b) => a.from - b.from)
  const draws = (trace.slices.get(render ?? -1) ?? [])
    .filter((each) => each.name === 'DrawFrame')
    .sort((a, b) => a.from - b.from)
  return frames.flatMap((frame, index) => {
    if (
      !windows.some(({ at, until }) => frame.from >= at && frame.from < until)
    )
      return []
    const next = frames[index + 1]?.from ?? Infinity
    const draw = draws.find(
      (each) => each.from >= frame.from && each.from < next,
    )
    const ui = overlap(trace.running.get(pid), frame.from, frame.to)
    const rt = draw
      ? overlap(trace.running.get(render ?? -1), draw.from, draw.to)
      : 0
    return [round(ui + rt)]
  })
}

/** The mean of the costs, and of the slowest 1% of them, the count rounded
 * up (#4418): to hold against 1000/165 and 1000/60 ms. */
export function costSummary(costs: number[]) {
  const sorted = [...costs].sort((a, b) => b - a)
  const tail = Math.ceil(costs.length * 0.01)
  const mean = (list: number[]) =>
    list.length === 0 ? 0 : round(list.reduce((a, b) => a + b, 0) / list.length)
  return {
    frames: costs.length,
    mean: mean(costs),
    tail,
    tailMean: mean(sorted.slice(0, tail)),
  }
}
