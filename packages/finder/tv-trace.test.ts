import assert from 'node:assert/strict'
import test from 'node:test'
import {
  costSummary,
  frameCosts,
  readTrace,
  tapStages,
  tracePlan,
  type SystemTrace,
} from './tv-trace.ts'

void test('the trace route can go to a shelf further down', () => {
  const trials = tracePlan({ shelf: 6 })
    .split('\n')
    .filter((line) => line.startsWith('mark trial '))
  assert.equal(trials.filter((line) => line.endsWith(' way down')).length, 5)
  assert.equal(trials[8], 'mark trial 8 vertical down')
  assert.equal(trials[9], 'mark trial 9 slow right')
})

void test('the trace route paces taps slow, quick and rapid on the same row', () => {
  const lines = tracePlan().split('\n')
  const trials = lines.filter((line) => line.startsWith('mark trial '))
  const kinds = trials.map((trial) => trial.split(' ').slice(3, 5).join(' '))
  // Startup, the first arrow and back on the first row, down to the second.
  assert.deepEqual(kinds.slice(0, 4), [
    'startup select',
    'first right',
    'tap left',
    'vertical down',
  ])
  // Then 1.5 s apart, 0.3 s apart and 0.15 s apart, four each way.
  const paces = ['slow', 'quick', 'rapid']
  for (const [at, pace] of paces.entries())
    assert.deepEqual(kinds.slice(4 + at * 8, 12 + at * 8), [
      ...Array<string>(4).fill(`${pace} right`),
      ...Array<string>(4).fill(`${pace} left`),
    ])
  assert.equal(trials.length, 4 + 24)
  // From one key down to the next of a quick run: 300 ms, a press of 45 ms.
  const quick = lines.indexOf(trials[13]!)
  assert.deepEqual(lines.slice(quick - 3, quick), [
    'wait 45',
    'up 22',
    'wait 255',
  ])
  const rapid = lines.indexOf(trials[21]!)
  assert.deepEqual(lines.slice(rapid - 3, rapid), [
    'wait 45',
    'up 22',
    'wait 105',
  ])
  // A slow tap waits out the rest work: 1.5 s to the next key.
  const slow = lines.indexOf(trials[5]!)
  assert.deepEqual(lines.slice(slow - 3, slow), [
    'wait 45',
    'up 22',
    'wait 1455',
  ])
  // The clocks are read at both ends, to place the keys in the trace.
  assert.equal(lines[0], 'clock')
  assert.equal(lines.filter(Boolean).at(-1), 'clock')
})

/** A few lines of atrace text, as the Fire Stick writes them: the UI thread
 * 100, its RenderThread 103 (whose own lines lack the process) and the
 * JavaScript thread 105. Times in seconds on the boot clock. */
const SAMPLE = String.raw`# tracer: nop
#           TASK-PID    TGID   CPU#  ||||    TIMESTAMP  FUNCTION
          <idle>-0     (-----) [000] d..3 10.000000: sched_switch: prev_comm=swapper/0 prev_pid=0 prev_prio=120 prev_state=R ==> next_comm=do.finder.debug next_pid=100 next_prio=110
 do.finder.debug-100   (  100) [000] ...1 10.001000: tracing_mark_write: B|100|Choreographer#doFrame
 do.finder.debug-100   (  100) [000] ...1 10.002000: tracing_mark_write: B|100|FabricEventEmitter.receiveEvent('topFocus')
 do.finder.debug-100   (  100) [000] ...1 10.002500: tracing_mark_write: E|100
 do.finder.debug-100   (  100) [000] d..4 10.003000: sched_wakeup: comm=mqt_v_js pid=105 prio=116 target_cpu=001
 do.finder.debug-100   (  100) [000] ...1 10.004000: tracing_mark_write: E|100
 do.finder.debug-100   (  100) [000] d..3 10.005000: sched_switch: prev_comm=do.finder.debug prev_pid=100 prev_prio=110 prev_state=S ==> next_comm=swapper/0 next_pid=0 next_prio=120
          <idle>-0     (-----) [001] d..3 10.006000: sched_switch: prev_comm=swapper/1 prev_pid=0 prev_prio=120 prev_state=R ==> next_comm=mqt_v_js next_pid=105 next_prio=116
        mqt_v_js-105   (  100) [001] d..3 10.016000: sched_switch: prev_comm=mqt_v_js prev_pid=105 prev_prio=116 prev_state=R+ ==> next_comm=RenderThread next_pid=103 next_prio=110
           <...>-103   (-----) [001] ...1 10.017000: tracing_mark_write: B|100|DrawFrame
           <...>-103   (-----) [001] ...1 10.019000: tracing_mark_write: E|100
           <...>-103   (-----) [001] d..3 10.020000: sched_switch: prev_comm=RenderThread prev_pid=103 prev_prio=110 prev_state=S ==> next_comm=mqt_v_js next_pid=105 next_prio=116
        mqt_v_js-105   (  100) [001] d..3 10.030000: sched_switch: prev_comm=mqt_v_js prev_pid=105 prev_prio=116 prev_state=S ==> next_comm=swapper/1 next_pid=0 next_prio=120
 do.finder.debug-100   (  100) [000] ...1 10.031000: tracing_mark_write: S|100|deliverInputEvent|7
`

void test('a trace gives each thread its CPU time, its wait for a CPU and its sections', () => {
  const trace = readTrace(SAMPLE)
  assert.equal(trace.names.get(105), 'mqt_v_js')
  assert.equal(trace.names.get(103), 'RenderThread')
  // The JavaScript thread ran 10 ms, was preempted, waited 4 ms and ran 10 ms.
  assert.deepEqual(trace.running.get(105), [
    [10006, 10016],
    [10020, 10030],
  ])
  // Woken at 3 ms, on a CPU at 6; preempted at 16, back at 20.
  assert.deepEqual(trace.runnable.get(105), [
    [10003, 10006],
    [10016, 10020],
  ])
  assert.deepEqual(
    trace.slices.get(100)?.map(({ name, from, to }) => [name, from, to]),
    [
      ["FabricEventEmitter.receiveEvent('topFocus')", 10002, 10002.5],
      ['Choreographer#doFrame', 10001, 10004],
    ],
  )
  // The RenderThread's lines name the process only in their sections.
  assert.deepEqual(trace.slices.get(103)?.[0]?.pid, 100)
  assert.deepEqual(trace.inputs, [{ pid: 100, at: 10031 }])
})

const slice = (name: string, from: number, to: number, depth = 0) => ({
  name,
  from,
  to,
  pid: 100,
  depth,
})

/** One tap at 1000 ms: the app gets the key 2 ms later, draws the ring on
 * the neighbour, hands the focus to JavaScript, which works until React
 * mounts the open card at 1110 in a long frame the RenderThread draws next. */
const TAP: SystemTrace = {
  names: new Map([
    [100, 'do.finder.debug'],
    [103, 'RenderThread'],
    [104, 'Jit thread pool'],
    [105, 'mqt_v_js'],
  ]),
  running: new Map<number, [number, number][]>([
    [
      100,
      [
        [1003, 1012],
        [1110, 1160],
      ],
    ],
    [
      105,
      [
        [1010, 1050],
        [1070, 1100],
      ],
    ],
    [104, [[1020, 1040]]],
    [
      103,
      [
        [1013, 1016],
        [1180, 1190],
      ],
    ],
  ]),
  runnable: new Map<number, [number, number][]>([[105, [[1050, 1060]]]]),
  slices: new Map([
    [
      100,
      [
        slice('Choreographer#doFrame', 1003, 1012),
        slice("FabricEventEmitter.receiveEvent('topFocus')", 1008, 1009, 1),
        slice(
          'MountItemDispatcher::mountViews mountItems to execute',
          1112,
          1140,
          2,
        ),
        slice('Choreographer#doFrame', 1110, 1175),
      ],
    ],
    [103, [slice('DrawFrame', 1013, 1016), slice('DrawFrame', 1178, 1192)]],
  ]),
  inputs: [{ pid: 100, at: 1002 }],
}

void test('a tap splits into the native ring, the JavaScript, the mount and the drawing', () => {
  assert.deepEqual(tapStages(TAP, 100, { at: 1000, until: 1500 }), {
    dispatched: 2,
    nativeFrame: 3,
    focusEvent: 8,
    mount: 112,
    mountFrame: { start: 110, length: 65, uiCpu: 50 },
    drawn: 192,
    // From the focus event to the mount: 70 ms on a CPU, 10 waiting for
    // one, 24 neither.
    js: { running: 70, runnable: 10, blocked: 24 },
    jit: 20,
    // No frame from the neighbour's ring at 1013 to the card's at 1178.
    longestGap: 165,
  })
})

void test('a frame costs its UI work and the drawing after it, and the slowest 1% round up', () => {
  // Two frames in the tap: 9 + 3 ms, and 50 + 10 ms.
  const costs = frameCosts(TAP, 100, [{ at: 1000, until: 1500 }])
  assert.deepEqual(costs, [12, 60])
  // 150 frames: the slowest 1% is two of them.
  const many = [...Array<number>(148).fill(5), 40, 60]
  assert.deepEqual(costSummary(many), {
    frames: 150,
    mean: 5.6,
    tail: 2,
    tailMean: 50,
  })
})
