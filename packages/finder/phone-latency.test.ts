import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import {
  playGuard,
  profileGuard,
  regionDistance,
  SCREEN,
  frameTargets,
  judgeTap,
  longestGap,
  phoneOverlay,
  phonePlan,
  launchSettled,
  readFrameStats,
  confirmFirstTap,
  readThreads,
  readTouches,
  wordsGuard,
  SAME,
} from './phone-latency.ts'

// The header of `dumpsys gfxinfo <package> framestats` on the Redmi Note 11
// Pro, Android 16, 2026-12-27.
const HEADER =
  'Flags,FrameTimelineVsyncId,IntendedVsync,Vsync,InputEventId,HandleInputStart,AnimationStart,PerformTraversalsStart,DrawStart,FrameDeadline,FrameStartTime,FrameInterval,WorkloadTarget,SyncQueued,SyncStart,IssueDrawCommandsStart,SwapBuffers,FrameCompleted,DequeueBufferDuration,QueueBufferDuration,GpuCompleted,SwapBuffersCompleted,DisplayPresentTime,CommandSubmissionCompleted,'
/** One frame, in ms from its intended vsync at 1000 ms. */
function frame(flags: number, at: Record<string, number>) {
  const ns = (ms: number) => String(Math.round(ms * 1e6))
  const columns = HEADER.split(',').filter(Boolean)
  return (
    columns
      .map((name) => {
        if (name === 'Flags') return String(flags)
        if (name === 'IntendedVsync') return ns(1000 + (at.start ?? 0))
        const value = at[name]
        if (value === undefined) return '0'
        return name.endsWith('Duration') ? ns(value) : ns(1000 + value)
      })
      .join(',') + ','
  )
}

void test('a frame costs the UI thread up to its sync and the RenderThread minus its buffer waits', () => {
  const second = {
    start: 16.67,
    HandleInputStart: 17,
    SyncQueued: 22,
    SyncStart: 22.5,
    IssueDrawCommandsStart: 24,
    SwapBuffers: 27,
    FrameCompleted: 28,
    DequeueBufferDuration: 0.5,
    QueueBufferDuration: 0.25,
    GpuCompleted: 31,
  }
  const log = [
    'Stats since: 1ns',
    '---PROFILEDATA---',
    HEADER,
    // UI 4 ms (0.5 → 4.5), RenderThread 6 − 1 = 5 ms (5 → 11, 1 ms waiting
    // for buffers), the GPU done 2 ms after the swap.
    frame(0, {
      HandleInputStart: 0.5,
      SyncQueued: 4.5,
      SyncStart: 5,
      IssueDrawCommandsStart: 6,
      SwapBuffers: 10,
      FrameCompleted: 11,
      DequeueBufferDuration: 0.75,
      QueueBufferDuration: 0.25,
      GpuCompleted: 12,
    }),
    frame(0, second),
    // A first draw after a layout change: not a frame of motion.
    frame(1, { start: 33.33, SyncQueued: 40, FrameCompleted: 45 }),
    '---PROFILEDATA---',
    // The next dump repeats the second frame.
    '---PROFILEDATA---',
    HEADER,
    frame(0, second),
    '---PROFILEDATA---',
  ].join('\n')
  assert.deepEqual(readFrameStats(log), {
    frames: [
      {
        start: 1000,
        ui: 4,
        render: 5,
        cost: 9,
        gpuAfterSwap: 2,
        elapsed: 11,
      },
      {
        start: 1016.67,
        ui: 5,
        render: 4.75,
        cost: 9.75,
        gpuAfterSwap: 4,
        elapsed: 11.33,
      },
    ],
    flagged: 1,
  })
})

void test('frame targets compare the mean and the slowest 1% with 165 and 60 FPS', () => {
  // 150 frames: ceil(1.5) = 2 make the slowest 1%. 148 of 5 ms and two of
  // 16 and 17 ms: mean 773 / 150 = 5.15 ms, slowest 1% 16.5 ms.
  const costs = [...Array.from({ length: 148 }, () => 5), 16, 17]
  assert.deepEqual(frameTargets(costs), {
    frames: 150,
    mean: 5.15,
    tail: 2,
    tailMean: 16.5,
    average: 'met',
    low: 'met',
  })
})

void test('frame targets use the unrounded thresholds', () => {
  // 6.07 ms is over 1000 / 165 = 6.0606 ms; 16.67 ms is over 1000 / 60.
  const costs = [...Array.from({ length: 99 }, () => 6.0), 16.67]
  const result = frameTargets(costs)
  assert.equal(result.tail, 1)
  assert.equal(result.low, 'missed')
  assert.equal(frameTargets([6.07]).average, 'missed')
  assert.equal(frameTargets([6.06]).average, 'met')
})

void test('no frames gives no verdict', () => {
  assert.deepEqual(frameTargets([]), {
    frames: 0,
    mean: undefined,
    tail: 0,
    tailMean: undefined,
    average: 'open',
    low: 'open',
  })
})

void test("touches and the threads' CPU come out of the run log", () => {
  const log = [
    'mark trial 1 tap search 1000000000',
    'touch down 470 2290 1002000000',
    'touch up 470 2290 1052000000',
    'exec-begin 2400000000',
    'thread 483927847 mqt_v_js',
    'thread 689437754 RenderThread',
    'thread 46189076 RenderThread',
    'thread 5000000 Signal Catcher',
    'exec-end 2410000000',
  ].join('\n')
  assert.deepEqual(readTouches(log), [
    { action: 'down', x: 470, y: 2290, at: 1002 },
    { action: 'up', x: 470, y: 2290, at: 1052 },
  ])
  assert.deepEqual(readThreads(log), [
    {
      at: 2400,
      threads: {
        mqt_v_js: 483.93,
        RenderThread: 735.63,
        'Signal Catcher': 5,
      },
    },
  ])
})

/** A trial's frames: when each came (ms), and how far the region of the
 * command is from the trial's first frame and from its last, and the whole
 * screen from its last. */
const look = (
  at: number,
  toStart: number,
  toEnd: number,
  whole = toEnd,
  present: number | 'none' = at + 4,
) => ({
  at,
  present: present === 'none' ? undefined : present,
  toStart,
  toEnd,
  whole,
})

void test('a tap is answered by the first frame whose tabs show where it went', () => {
  // Touch down at 1000. The tab bar changes at 1083 (presented at 1087),
  // the page below it is done at 1400.
  const looks = [
    look(990, 0, 20, 30),
    look(1050, 0, 20, 30),
    look(1083, 20, 0, 25),
    look(1200, 20, 0, 12),
    look(1400, 20, 0, 0),
    look(1500, 20, 0, 0),
  ]
  assert.deepEqual(judgeTap(1000, looks), {
    verdict: 'answered',
    answered: 87,
    settled: 404,
    firstChange: 87,
  })
})

void test('a tap whose screen never changes was ignored', () => {
  const looks = [look(990, 0, 0), look(1100, 0, 0), look(1500, 1, 1)]
  assert.deepEqual(judgeTap(1000, looks), {
    verdict: 'ignored',
    answered: undefined,
    settled: undefined,
    firstChange: undefined,
  })
})

void test('without a match to a presentation, the time is when the recorder composed the frame', () => {
  const looks = [look(990, 0, 20), look(1100, 20, 0, 0, 'none')]
  assert.equal(judgeTap(1000, looks).answered, 100)
})

void test('a launch is drawn when the tabs are in place and settled when nothing moves after', () => {
  // am start at 5000. Launcher until 5300, the splash, the tabs at 5900 with
  // the shelves still coming, everything still from 7000.
  const looks = [
    look(4990, 0, 40, 60),
    look(5300, 30, 30, 50),
    look(5900, 40, 0, 20),
    look(6500, 40, 0, 8),
    look(6800, 40, 0, SAME + 1),
    look(7000, 40, 0, 1),
    look(8000, 40, 0, 0),
  ]
  assert.deepEqual(launchSettled(5000, looks), {
    firstFrame: 304,
    drawn: 904,
    settled: 2004,
  })
})

const blank = () => new Uint8Array(SCREEN.width * SCREEN.height)
function paint(
  frame: Uint8Array,
  box: { x: number; y: number; w: number; h: number },
  gray: number,
) {
  for (let y = box.y; y < box.y + box.h; y++)
    frame.fill(gray, y * SCREEN.width + box.x, y * SCREEN.width + box.x + box.w)
  return frame
}

void test('a small change in a region counts, however large the region', () => {
  // A tab's icon of 20 x 20 turns from black to white in a region the width
  // of the screen: under 1 gray level over the region, 255 in its tiles.
  const region = { x: 0, y: 1100, w: 540, h: 100 }
  const before = blank()
  const after = paint(blank(), { x: 100, y: 1120, w: 20, h: 20 }, 255)
  assert.ok(regionDistance(before, after, region) > SAME)
  assert.equal(
    regionDistance(before, after, { x: 0, y: 40, w: 540, h: 1000 }),
    0,
  )
})

void test('a cold launch stops the app first and a warm one leaves it for the home screen', () => {
  const cold = phonePlan('app.id', 'cold', 'signed-in', 'Ana').split('\n')
  const warm = phonePlan('app.id', 'warm', 'signed-in', 'Ana').split('\n')
  const launch = (lines: string[]) => lines.indexOf('mark trial 0 launch tabs')
  assert.ok(cold.indexOf('exec am force-stop app.id') < launch(cold))
  // Both launch from the home screen, whatever app was in front before.
  const home = cold.indexOf('key 3')
  assert.ok(home >= 0 && home < cold.indexOf('exec am force-stop app.id'))
  assert.ok(!warm.includes('exec am force-stop app.id'))
  assert.ok(warm.indexOf('key 3') < launch(warm))
  for (const lines of [cold, warm])
    assert.equal(
      lines[launch(lines) + 1],
      'exec am start -W -n app.id/cloud.temestudo.finder.MainActivity',
    )
})

void test('an early run is the launch and one tap, at the time asked for (#5054)', () => {
  const lines = phonePlan('app.id', 'cold', 'signed-in', undefined, 1000)
    .trim()
    .split('\n')
  assert.deepEqual(
    lines.filter((line) => line.startsWith('mark trial')),
    ['mark trial 0 launch tabs', 'mark trial 1 first explore'],
  )
  const first = lines.indexOf('mark trial 1 first explore')
  // Nothing is read between the two, and the app in front is still asked for.
  assert.deepEqual(lines.slice(first - 3, first + 2), [
    'exec am start -W -n app.id/cloud.temestudo.finder.MainActivity',
    'front app.id',
    'wait 1000',
    'mark trial 1 first explore',
    'down 324 2250',
  ])
})

const firstTap = {
  kind: 'first',
  target: 'explore',
  verdict: 'answered',
  answered: 85,
  answeredEarliest: 70,
}

void test('launch pixels cannot confirm an early tap without a final tab', () => {
  for (const text of ['', 'ends on \n']) {
    const result = confirmFirstTap(firstTap, text, '0')
    assert.equal(result.verdict, 'inconclusive')
    assert.equal(result.reason, 'missing-final-tab')
    assert.equal(result.answered, undefined)
    assert.equal(result.answeredEarliest, undefined)
  }
})

void test('a different final tab rules out both answer times', () => {
  const result = confirmFirstTap(firstTap, 'ends on home\n', '1000')
  assert.equal(result.verdict, 'ignored')
  assert.equal(result.ends, 'home')
  assert.equal(result.answered, undefined)
  assert.equal(result.answeredEarliest, undefined)
})

void test('the requested final tab preserves the pixel verdict and times', () => {
  assert.deepEqual(
    confirmFirstTap(firstTap, 'x 1\nends on explore\n', '1000'),
    {
      ...firstTap,
      ends: 'explore',
    },
  )
})

void test('ordinary runs and launch frames need no tab confirmation', () => {
  assert.deepEqual(confirmFirstTap(firstTap, '', undefined), firstTap)
  const launch = { kind: 'launch', settled: 300 }
  assert.deepEqual(confirmFirstTap(launch, '', '1000'), launch)
})

void test('the first command is a tap on Explorar, then the tabs in turn', () => {
  const lines = phonePlan('app.id', 'cold', 'signed-in', 'Ana').split('\n')
  const trials = lines.filter((line) => line.startsWith('mark trial'))
  assert.deepEqual(trials.slice(0, 4), [
    'mark trial 0 launch tabs',
    'mark trial 1 first explore',
    'mark trial 2 tap today',
    'mark trial 3 tap explore',
  ])
  // Each tap goes down and up 50 ms later on the tab's centre.
  const first = lines.indexOf('mark trial 1 first explore')
  assert.deepEqual(lines.slice(first + 1, first + 4), [
    'down 324 2250',
    'wait 50',
    'up 324 2250',
  ])
  // Flings for the frame cost close the route.
  assert.ok(trials.some((line) => line.includes(' fling ')))
})

void test('signed out, the first command opens Sobre o Finder and Back returns to Entrar', () => {
  const lines = phonePlan('app.id', 'cold', 'signed-out').split('\n')
  const trials = lines.filter((line) => line.startsWith('mark trial'))
  assert.deepEqual(trials.slice(0, 4), [
    'mark trial 0 launch entrar',
    'mark trial 1 first about',
    'mark trial 2 back entrar',
    'mark trial 3 tap about',
  ])
  const first = lines.indexOf('mark trial 1 first about')
  assert.deepEqual(lines.slice(first + 1, first + 4), [
    'down 194 1808',
    'wait 50',
    'up 194 1808',
  ])
  const back = lines.indexOf('mark trial 2 back entrar')
  assert.equal(lines[back + 1], 'key 4')
  assert.ok(!trials.some((line) => line.includes(' fling ')))
})

void test("the phone's overlay, brought down to the TV's strip, reads as the time", () => {
  // Two frames of a recording on the Redmi Note 11 Pro, 2026-12-27: the
  // crop at the top left of the 1200 x 1200 square, 250 x 30 each.
  const pgm = readFileSync(
    new URL('phone-latency-overlay.pgm', import.meta.url),
  )
  const pixels = pgm.subarray(pgm.length - 250 * 60)
  assert.equal(phoneOverlay(pixels.subarray(0, 250 * 30)), '13:43:16.628')
  assert.equal(phoneOverlay(pixels.subarray(250 * 30)), '13:43:21.647')
})

void test('the longest stall is the widest gap between presentations from the input to rest', () => {
  // Input at 1000, at rest at 1400: no frame from 1060 to 1290.
  const presents = [900, 1010, 1060, 1290, 1300, 1400, 1700]
  assert.equal(longestGap(presents, 1000, 1400), 230)
  // Before the first presentation counts too: nothing came for 300 ms.
  assert.equal(longestGap([1300, 1310], 1000, 1310), 300)
  assert.equal(longestGap([], 1000, 1400), 400)
})

const bar = (face: string, app = 'app.id', place = '[939,2190][1005,2256]') =>
  `<node text="" resource-id="menu/today" package="${app}" content-desc="Início" bounds="[0,2178][216,2321]" />` +
  `<node text="" resource-id="menu/you" class="android.view.View" package="${app}" content-desc="Você" bounds="[864,2178][1080,2321]" >` +
  `<node text="" resource-id="face" package="${app}" content-desc="" bounds="[939,2190][1005,2256]" />` +
  `<node text="" resource-id="" class="android.widget.ImageView" package="${app}" content-desc="${face}" bounds="${place}" /></node>`

void test('only the tab bar with the named profile lets a script go on', () => {
  const passes = (dump: string) => {
    const { pattern } = profileGuard('app.id', 'Ana')
    return new RegExp(pattern).test(dump)
  }
  assert.ok(passes(bar('Ana')))
  // Another profile is open, and hers is a face on the page.
  assert.ok(!passes(bar('Bia')))
  assert.ok(
    !passes(
      '<node resource-id="" package="app.id" content-desc="Ana" bounds="[44,300][250,500]" />' +
        bar('Bia'),
    ),
  )
  assert.ok(!passes(bar('Bia') + bar('Ana', 'app.id', '[44,300][250,500]')))
  assert.ok(!passes(bar('Ana Bia')))
  // Another app's, an error page's and the picker's screens have no bar.
  assert.ok(!passes(bar('Ana', 'other.id')))
  assert.ok(!passes('<node text="Tentar de novo" package="app.id" />'))
  assert.throws(() => profileGuard('app.id', undefined))
  assert.throws(() => profileGuard('app.id', '.*'))
})

void test('a signed-in launch reads the screen before its first touch', () => {
  const lines = phonePlan('app.id', 'cold', 'signed-in', 'Ana').split('\n')
  const guard = lines.findIndex((line) => line.startsWith('guard '))
  assert.ok(guard > lines.findIndex((line) => line.includes('am start')))
  assert.ok(guard < lines.findIndex((line) => line.startsWith('down ')))
  // From then on every input asks first which app is in front.
  const front = lines.indexOf('front app.id')
  assert.ok(front > guard)
  assert.ok(front < lines.findIndex((line) => line.startsWith('down ')))
  assert.throws(() => phonePlan('app.id', 'cold', 'signed-in'))
})

void test('a guard on words finds them in the app, by text or description', () => {
  const { pattern, command } = wordsGuard('app.id', 'Próximo episódio', {
    x: 928,
    y: 1790,
  })
  const finds = (node: string) => new RegExp(pattern).test(node)
  const at = 'bounds="[44,1702][1036,1875]"'
  assert.ok(
    finds(
      `<node text="" package="app.id" content-desc="Próximo episódio" ${at} />`,
    ),
  )
  assert.ok(
    finds(
      `<node text="Próximo episódio" package="app.id" content-desc="" ${at} />`,
    ),
  )
  assert.ok(
    !finds(
      `<node text="Próximo episódio" package="other.id" content-desc="" ${at} />`,
    ),
  )
  assert.ok(
    !finds(`<node text="Próximo" package="app.id" content-desc="" ${at} />`),
  )
  // The touch has to fall inside what it found.
  assert.match(command, /-le 928 .*-ge 928 .*-le 1790 .*-ge 1790 /)
  assert.throws(() => wordsGuard('app.id', "x' .*", { x: 1, y: 1 }))
})

void test('a film plays only from its start, or from where a run of the route left it', () => {
  const { pattern } = playGuard('app.id', { x: 540, y: 1606 })
  const plays = (label: string) =>
    new RegExp(pattern).test(
      `<node text="${label}" package="app.id" content-desc="" bounds="[44,1540][1036,1670]" />`,
    )
  assert.ok(plays('Assistir neste celular'))
  assert.ok(plays('Continuar de 0:26'))
  assert.ok(plays('Continuar de 4:59 · 1080p'))
  assert.ok(!plays('Continuar de 5:00'))
  assert.ok(!plays('Continuar de 14:02 · 1080p'))
  assert.ok(!plays('Continuar de 1:02:03'))
})

void test('a frame still being drawn when it was read waits for the reading that has it whole', () => {
  // Its row keeps the end of the frame that had the slot before, seconds ago.
  const drawing = {
    HandleInputStart: 1,
    SyncQueued: 2,
    SyncStart: 3,
    SwapBuffers: 8,
    FrameCompleted: -900,
  }
  const reading = (row: string) =>
    ['---PROFILEDATA---', HEADER, row, '---PROFILEDATA---'].join('\n')
  assert.deepEqual(readFrameStats(reading(frame(0, drawing))).frames, [])
  const later = readFrameStats(
    reading(frame(0, { ...drawing, FrameCompleted: 13 })) +
      '\n' +
      reading(frame(0, drawing)),
  )
  assert.deepEqual(
    later.frames.map((each) => each.cost),
    [11],
  )
})
