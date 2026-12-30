import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import {
  CARD,
  earliestPresent,
  frameTimes,
  guardedPlan,
  judgeTrial,
  launchPlan,
  matchPresents,
  readOverlay,
  readRun,
  ringTimings,
  pickerStrips,
  posterBeside,
  regionDistances,
  ringedInSpot,
  ROW,
  SAME,
  settledAt,
  stoppedAt,
  summarize,
} from './tv-latency.ts'

void test('the route can walk a longer shelf further down, and further along it', () => {
  const lines = launchPlan('layer#0', { shelf: 6, far: 10 }).split('\n')
  const trials = lines.filter((line) => line.startsWith('mark trial '))
  // Five shelves passed on the way are not measured apart: one mark for all.
  assert.equal(trials[3], 'mark trial 3 way down -')
  assert.equal(trials[4], 'mark trial 4 vertical down -')
  assert.equal(trials[5], 'mark trial 5 tap right p2')
  assert.equal(trials[14], 'mark trial 14 tap right p11')
  assert.equal(trials[24], 'mark trial 24 tap left p1')
  const way = lines.slice(lines.indexOf(trials[3]!), lines.indexOf(trials[4]!))
  assert.equal(way.filter((line) => line === 'down 20').length, 5)
})

void test('a summary counts a missing response as slower than any other', () => {
  // 20 taps: 18 answered between 40 and 125 ms, two never answered.
  const answered = [
    40, 50, 55, 60, 62, 64, 70, 72, 75, 80, 85, 90, 95, 98, 99, 100, 110, 125,
  ]
  const summary = summarize([...answered, undefined, undefined])
  assert.deepEqual(summary, {
    samples: 20,
    failures: 2,
    p50: 80,
    p95: undefined,
    max: undefined,
    within100: 0.8,
  })
})

void test('a summary of answered taps gives the nearest-rank percentiles', () => {
  const summary = summarize([30, 10, 20, 40, 200])
  assert.deepEqual(summary, {
    samples: 5,
    failures: 0,
    p50: 30,
    p95: 200,
    max: 200,
    within100: 0.8,
  })
})

void test('each recorded frame takes the app presentation it shows', () => {
  // Fire Stick, 2026-12-27: frames as the recorder composed them and the app
  // layer's presentations, in ms after the key went down. A frame comes up to
  // 3.5 ms after its presentation or up to 13.6 ms before it.
  const frames = [394.1, 417.8, 644.9, 662.4, 694.4, 710.9, 727.7, 761]
  const presents = [
    300.2, 407.6, 424.3, 657.9, 674.6, 691.2, 707.9, 724.6, 758, 791.3,
  ]
  assert.deepEqual(
    matchPresents(frames, presents),
    [407.6, 424.3, 657.9, 674.6, 691.2, 707.9, 724.6, 758],
  )
})

void test('a frame with no presentation near it has none', () => {
  // Another layer changed: the menu, say, or the dump missed the frame.
  assert.deepEqual(matchPresents([100, 500, 517], [116.7, 533.3]), [
    116.7,
    undefined,
    533.3,
  ])
})

void test('a run log gives its keys, clocks, marks and valid presentations', () => {
  // As the key presser writes it on the device, with a SurfaceFlinger dump.
  const log = [
    'clock 1798385586115 1097305658373468 -10800000',
    'mark trial 3 tap right 1097305658400000',
    'key down 22 0 1097306158254776',
    'key up 22 0 1097306203132468',
    'exec-begin 1097307364306776',
    '16683350',
    '1097074569326070\t1097074598231070\t1097074575401608',
    '0\t0\t0',
    '1097074623628608\t9223372036854775807\t1097074630140839',
    '1097074623628608\t1097074631624762\t1097074630140839',
    '',
    'exec-end 1097308706572622',
    'exec-begin 1097309000000000',
    '16683350',
    '1097074623628608\t1097074631624762\t1097074630140839',
    'exec-end 1097309100000000',
  ].join('\n')
  assert.deepEqual(readRun(log), {
    clocks: [
      {
        realtime: 1798385586115,
        monotonic: 1097305658.373468,
        zone: -10800000,
      },
    ],
    marks: [{ name: 'trial 3 tap right', at: 1097305658.4 }],
    keys: [
      { action: 'down', code: 22, repeat: 0, at: 1097306158.254776 },
      { action: 'up', code: 22, repeat: 0, at: 1097306203.132468 },
    ],
    presents: [1097074598.23107, 1097074631.624762],
    period: 16.68335,
  })
})

void test("the recorder's overlay gives the wall clock time of each frame", () => {
  // Two overlays from a 960x540 screenrecord --bugreport on the AFTSS, the
  // top 24 rows and 200 columns of each frame, read by eye.
  const pgm = readFileSync(new URL('tv-latency-overlay.pgm', import.meta.url))
  const pixels = pgm.subarray(pgm.length - 200 * 48)
  assert.equal(readOverlay(pixels.subarray(0, 200 * 24)), '12:33:07.009')
  assert.equal(readOverlay(pixels.subarray(200 * 24)), '12:33:08.460')
})

void test('an overlay that is not there reads as nothing', () => {
  assert.equal(readOverlay(new Uint8Array(200 * 24)), undefined)
})

void test('frames go on the monotonic clock by the median of their overlays', () => {
  // The device read 1798385586115 on the wall clock with the monotonic clock
  // at 1097305658.373468 ms, three hours behind UTC. The frame shown at
  // 12:33:07.009 local time came 894 ms of wall clock later.
  const clock = {
    realtime: 1798385586115,
    monotonic: 1097305658.373468,
    zone: -3 * 3600_000,
  }
  const placed = frameTimes(
    [
      { pts: 0 },
      { pts: 2.867711, overlay: '12:33:07.009' },
      { pts: 3.890967, overlay: '12:33:08.032' },
      { pts: 4.318889, overlay: '12:33:08.460' },
    ],
    clock,
  )
  // The middle offset is the last frame's: the first lands 0.178 ms early.
  const expected = [
    1097306552.195468 - 2867.711,
    1097306552.195468,
    1097306552.195468 + 1023.256,
    1097306552.195468 + 1451.178,
  ]
  assert.equal(placed?.read, 3)
  placed?.times.forEach((time, at) =>
    assert.ok(Math.abs(time - expected[at]!) < 0.001, `${at}: ${time}`),
  )
  assert.ok(Math.abs((placed?.spread ?? 0) - 0.178) < 0.001)
})

/** A frame's distances from the trial's settled frames, in gray levels: the
 * ring's place to the end's, the words and the picture to both. */
function look(
  at: number,
  ring: number,
  words: [start: number, end: number],
  picture: [start: number, end: number],
  present?: number,
) {
  return {
    at,
    present,
    ring,
    words: { start: words[0], end: words[1] },
    picture: { start: picture[0], end: picture[1] },
  }
}

void test('focus counts from the first frame with the ring and the new words', () => {
  // The first tap of 2026-12-27: the ring went to the neighbour at 394 ms,
  // the card at the spot took the new words at 645 ms over the old picture,
  // and the new picture was in at 761 ms.
  const trial = judgeTrial(0, [
    look(-500, 0.5, [0.4, 30], [0.3, 40]),
    look(394.1, 25, [0.5, 30], [0.4, 40], 407.6),
    look(417.8, 24, [0.6, 30], [0.5, 40], 424.3),
    look(644.9, 0.8, [28, 0.9], [2, 38], 657.9),
    look(694.4, 0.7, [29, 0.6], [20, 19], 691.2),
    look(761, 0.6, [30, 0.5], [39, 1.1], 758),
    look(1200, 0.4, [30, 0.2], [40, 0.3], 1205),
  ])
  assert.deepEqual(trial, {
    verdict: 'answered',
    focus: { presented: 657.9, composed: 644.9 },
    picture: { presented: 758, composed: 761 },
    firstChange: { presented: 407.6, composed: 394.1 },
    ringAwayFirst: true,
    stalePicture: true,
  })
})

void test('a trial with no frame of the new title has no answer', () => {
  const trial = judgeTrial(0, [
    look(-500, 0.5, [0.4, 30], [0.3, 40]),
    look(394.1, 25, [0.5, 30], [0.4, 40], 407.6),
  ])
  assert.equal(trial.verdict, 'missing')
  assert.equal(trial.focus, undefined)
})

void test('a trial whose start and end look alike cannot be judged', () => {
  // Words and picture the same before and after: the arrow went nowhere, or
  // two titles share a caption.
  const trial = judgeTrial(0, [
    look(-500, 0.5, [0.4, 0.5], [0.3, 0.4]),
    look(100, 0.5, [0.4, 0.5], [0.3, 0.4], 110),
  ])
  assert.equal(trial.verdict, 'unclassifiable')
})

void test('two crops of the fixed spot differ in the ring, the words or the picture', () => {
  const { width, height } = CARD
  const blank = new Uint8Array(width * height)
  const paint = (x: number, y: number, w: number, h: number) => {
    const crop = blank.slice()
    for (let row = y; row < y + h; row++)
      crop.fill(255, row * width + x, row * width + x + w)
    return crop
  }
  assert.deepEqual(regionDistances(blank, blank), {
    ring: 0,
    words: 0,
    picture: 0,
  })
  // The ring's left edge, 3 px wide at 1080p, 1.5 px here: at 960x540 the
  // card's left side is at x = 106, and the crop starts at x = 100.
  const ringOnly = regionDistances(blank, paint(5, 20, 2, 220))
  assert.ok(
    ringOnly.ring > SAME && ringOnly.words === 0 && ringOnly.picture === 0,
  )
  // A caption under the card, at y = 320 on the screen.
  const wordsOnly = regionDistances(blank, paint(20, 268, 200, 16))
  assert.ok(
    wordsOnly.words > SAME && wordsOnly.ring === 0 && wordsOnly.picture === 0,
  )
  // The middle of the picture.
  const pictureOnly = regionDistances(blank, paint(150, 80, 150, 100))
  assert.ok(
    pictureOnly.picture > SAME &&
      pictureOnly.ring === 0 &&
      pictureOnly.words === 0,
  )
})

void test('a launch walks the same route with timed keys and a dump after each trial', () => {
  const plan = launchPlan('layer#0')
  const lines = plan.split('\n')
  const trials = lines.filter((line) => line.startsWith('mark trial '))
  // Startup, the first arrow, back, down to the second row, eight steps each
  // way, four bursts of three, two holds, four vertical moves and OK.
  assert.equal(trials.length, 1 + 2 + 1 + 16 + 12 + 2 + 4 + 1)
  assert.equal(trials[1], 'mark trial 1 first right -')
  assert.equal(trials[4], 'mark trial 4 tap right p2')
  assert.equal(trials[20], 'mark trial 20 rapid right p2')
  // A tap holds its key 45 ms, as a remote's press does.
  const tap = lines.indexOf(trials[4]!)
  assert.deepEqual(lines.slice(tap + 1, tap + 4), [
    'down 22',
    'wait 45',
    'up 22',
  ])
  // The last tap of a burst comes 150 ms after the one before it.
  const third = lines.indexOf(trials[22]!)
  assert.deepEqual(lines.slice(third - 2, third), ['up 22', 'wait 105'])
  // A held key repeats from 500 ms every 50 ms, as Android's own repeat does.
  // Holds come last: a long one to the left would open the menu.
  assert.deepEqual(
    trials.slice(32).map((trial) => trial.split(' ').slice(3, 5).join(' ')),
    [
      'vertical down',
      'vertical up',
      'vertical down',
      'vertical up',
      'hold right',
      'ok select',
      'hold left',
    ],
  )
  const hold = lines.indexOf(trials[36]!)
  assert.deepEqual(lines.slice(hold + 1, hold + 5), [
    'down 22',
    'wait 500',
    'repeat 22 1',
    'wait 50',
  ])
  assert.ok(lines.includes('exec dumpsys SurfaceFlinger --latency "layer#0"'))
  assert.equal(lines.filter((line) => line.startsWith('exec')).length, 31)
})

void test('a held arrow settles at the first frame that stays like the end', () => {
  const looks = [
    look(100, 0.4, [9, 9], [9, 9]),
    look(300, 0.4, [9, 0.5], [9, 0.6], 310),
    look(320, 8, [9, 9], [9, 9], 327),
    look(500, 0.4, [9, 0.5], [9, 2], 510),
    look(800, 0.3, [9, 0.2], [9, 0.3], 811),
  ]
  assert.deepEqual(settledAt(200, looks), { presented: 510, composed: 500 })
  assert.equal(settledAt(900, looks), undefined)
})

void test('one changed digit in the words under the card is a difference', () => {
  // "2001 · 2h58" and "2021 · 2h32": a few small glyphs in a long line.
  const { width, height } = CARD
  const before = new Uint8Array(width * height)
  const after = before.slice()
  for (let row = 270; row < 280; row++)
    after.fill(200, row * width + 40, row * width + 46)
  assert.ok(regionDistances(before, after).words > SAME)
})

void test('an unrecorded presentation before the focus frame bounds it from below', () => {
  // The recorder showed 400 and then 450: the app presented 417 and 433 too,
  // and either could already have had the ring on the new title.
  const presents = [383, 400, 417, 433, 450, 467]
  assert.equal(earliestPresent(presents, 400, 450), 417)
  // Nothing between: the focus frame is the first.
  assert.equal(earliestPresent(presents, 433, 450), 450)
})

void test('a line of another dump that has a tab is no frame', () => {
  const run = readRun(
    [
      'exec-begin',
      '8333333',
      '1000000\t2000000\t3000000',
      'Stats since:\tnot a time',
      '4000000\t1500000\t3000000',
      'exec-end',
    ].join('\n'),
  )
  assert.deepEqual(run.presents, [1.5, 2])
})

void test('a plan looks at the picker before its first key, and at the open profile before its second', () => {
  const plan = [
    'wait 10',
    'mark trial 0 startup select -',
    'down 23',
    'wait 40',
  ]
  const rest = ['up 23', 'wait 900', 'mark trial 1 first right p2', 'down 22']
  assert.deepEqual(
    guardedPlan([...plan, ...rest].join('\n'), {
      ring: { from: 0, bytes: 24, sum: 'cc' },
      picker: { from: 48, bytes: 832, sum: 'aa' },
      profile: { from: 0, bytes: 256, sum: 'bb' },
    })
      .split('\n')
      .map((line) => line.split(' ').slice(0, 3).join(' ')),
    [
      'wait 10',
      'expect ring cc',
      'expect picker aa',
      'mark trial 0',
      'down 23',
      'wait 40',
      'up 23',
      'wait 900',
      'expect profile bb',
      'mark trial 1',
      'down 22',
    ],
  )
})

void test('the picker is told by the ring on the good screenshot, wherever it is', () => {
  const pixels = new Uint8Array(1920 * 1080 * 4)
  const row = 282 * 1920
  const paint = (x: number, wide: number) => {
    for (let at = x; at < x + wide; at++)
      pixels.set([246, 239, 242, 255], (row + at) * 4)
  }
  assert.throws(() => pickerStrips(pixels), /no ring/)
  // Part of a picture, as wide as no ring.
  paint(50, 20)
  paint(352, 6)
  paint(578, 6)
  assert.deepEqual(pickerStrips(pixels), {
    ring: { from: (row + 352) * 4, bytes: 24 },
    picker: { from: (row + 364) * 4, bytes: 832 },
  })
})

void test('a run that stopped at the wrong screen says which', () => {
  assert.equal(stoppedAt('clock 1 2 3\nstopped picker\n'), 'picker')
  assert.equal(stoppedAt('key down 23 0 5\n'), undefined)
})

void test('the poster beside the open card counts in the spot only in the ring', () => {
  const row = (paint: [x: number, w: number, gray: number][]) => {
    const pixels = new Uint8Array(ROW.width * ROW.height)
    for (const [x, w, gray] of paint)
      for (let y = 0; y < ROW.height; y++)
        pixels.fill(gray, y * ROW.width + x, y * ROW.width + x + w)
    return pixels
  }
  const ring: [number, number, number][] = [
    [5, 3, 240],
    [174, 3, 240],
  ]
  // The open card in its ring, then the next poster, 160 wide, gray 90.
  const poster = posterBeside(
    row([
      [11, 430, 40],
      [456, 160, 90],
    ]),
  )
  assert.equal(ringedInSpot(row([...ring, [11, 160, 90]]), poster), true)
  assert.equal(ringedInSpot(row([[11, 160, 90]]), poster), false, 'no ring')
  assert.equal(
    ringedInSpot(row([...ring, [11, 160, 130]]), poster),
    false,
    'another title',
  )
})

const ringRun = [
  'mark trial 1 first right - 999000000',
  'key down 22 0 1000000000 1000',
  'ring key 1000 1002000000 22',
  'ring focus 1000 1005000000 0',
  'ring draw 1000 1011000000 1009',
  'Flags,Vsync,DrawStart,SyncQueued,SwapBuffers,FrameCompleted,',
  '0,1009000000,1010000000,1012000000,1015000000,1018000000,',
  '0\t1017000000\t1007000000',
  '0\t1033000000\t1016000000',
].join('\n')

void test('a ring draw matches its own frame even when an older buffer is presented first', () => {
  assert.deepEqual(ringTimings(ringRun + '\n0\t1033000000\t1016000000'), [
    {
      trial: 1,
      dispatchMs: 2,
      focusMs: 5,
      drawMs: 11,
      swapMs: 15,
      completedMs: 18,
      estimatedPresentMs: 33,
      candidates: 1,
    },
  ])
})

void test('a missing draw, another key, a late fence or two buffers give no presentation', () => {
  for (const log of [
    ringRun.replace('ring draw', 'absent'),
    ringRun.replace('ring focus 1000', 'ring focus 999'),
    ringRun.replace('1016000000', '1019000000'),
    ringRun + '\n0\t1050000000\t1017000000',
  ]) {
    assert.equal(ringTimings(log)[0]?.estimatedPresentMs, null)
  }
})

void test('AFTMM matches a unique desired time during swap even with a late GPU fence', () => {
  const run = ringRun.replace(
    '0\t1033000000\t1016000000',
    '1015500000\t1033000000\t1025000000',
  )
  assert.equal(ringTimings(run)[0]?.estimatedPresentMs, 33)
  for (const other of [
    run + '\n1016500000\t1050000000\t1025000000',
    run.replace('1015500000', '1019000000'),
    run.replace('1033000000', '9223372036854775807'),
    run.replace('1025000000', '1035000000'),
  ]) {
    assert.equal(ringTimings(other)[0]?.estimatedPresentMs, null)
  }
})
