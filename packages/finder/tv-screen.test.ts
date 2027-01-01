import assert from 'node:assert/strict'
import test from 'node:test'
import { ROUTES } from './tv-routes.ts'
import {
  commandDistance,
  frameBudget,
  judgeScreen,
  readFrameStats,
  regionDistance,
  screenPlan,
  tileDistance,
  type ScreenLook,
} from './tv-screen.ts'

// Frames 16.7 ms apart; the key goes down at 1000 ms. `start` and `end`: how
// far the watched part of the frame is from the settled frame before the key
// and from the settled frame at the end of the trial; `response`: how far the
// part that shows the command (a menu item, a tab) is from the end.
const look = (
  at: number,
  start: number,
  end: number,
  response = end,
): ScreenLook => ({ at, present: at - 2, start, end, response })

void test('a page change is answered when its selection shows and settled when the whole page stays', () => {
  const looks = [
    look(983, 0, 40),
    look(1000, 0, 40),
    look(1017, 0, 40),
    look(1033, 12, 35, 20), // the ring starts to move
    look(1050, 15, 30, 1), // the menu item has the ring: the response
    look(1067, 30, 9, 0), // the page is still drawing
    look(1083, 40, 0, 0), // the page is in place
    look(1100, 40, 0, 0),
  ]
  assert.deepEqual(judgeScreen(1000, looks), {
    verdict: 'answered',
    firstChange: { presented: 1031, composed: 1033 },
    response: { presented: 1048, composed: 1050 },
    settled: { presented: 1081, composed: 1083 },
  })
})

void test('a key whose screen ends as it began is a response that never came', () => {
  const looks = [look(983, 0, 1), look(1000, 0, 1), look(1017, 0, 0)]
  assert.deepEqual(judgeScreen(1000, looks), { verdict: 'unchanged' })
})

void test('a letter typed over results that stay the same is still answered', () => {
  // The results (`end`) never change; the query (`response`) does.
  const looks = [look(983, 0, 0, 20), look(1000, 0, 0, 20), look(1017, 0, 0, 0)]
  const trial = judgeScreen(990, looks)
  assert.equal(trial.verdict, 'answered')
  assert.deepEqual(trial.response, { presented: 1015, composed: 1017 })
})

void test('a screen that leaves the end again has not settled until it comes back', () => {
  // A delayed answer replaces the page for a moment: the last return counts.
  const looks = [
    look(983, 0, 30),
    look(1000, 20, 0),
    look(1017, 25, 18),
    look(1033, 20, 0),
    look(1050, 20, 0),
  ]
  const trial = judgeScreen(990, looks)
  assert.equal(trial.verdict, 'answered')
  assert.deepEqual(trial.response, { presented: 998, composed: 1000 })
  assert.deepEqual(trial.settled, { presented: 1031, composed: 1033 })
})

void test('a burst that passes its last item on the way is answered only when it rests there', () => {
  // Down, down, up from 1000 ms, the last at 1300: the ring crosses the item
  // it ends on at 1100, goes one further and comes back.
  const looks = [
    look(983, 0, 30),
    look(1100, 30, 0),
    look(1310, 40, 30),
    look(1400, 30, 0),
    look(1417, 30, 0),
  ]
  const trial = judgeScreen(1000, looks, 1300)
  assert.equal(trial.verdict, 'answered')
  assert.deepEqual(trial.firstChange, { presented: 1098, composed: 1100 })
  assert.deepEqual(trial.response, { presented: 1398, composed: 1400 })
})

// 480 x 270 gray frames; a mark is a bright block on a dark page.
const page = (...marks: [x: number, y: number, w: number, h: number][]) => {
  const bytes = new Uint8Array(480 * 270).fill(20)
  for (const [x, y, w, h] of marks)
    for (let row = y; row < y + h; row++)
      bytes.fill(200, row * 480 + x, row * 480 + x + w)
  return bytes
}

void test('a typed I, one faint pixel wide in the query, is a change', () => {
  // Scaled down to this frame, the letter's stroke is blended with the page.
  const typed = page()
  for (let row = 24; row < 30; row++) typed[row * 480 + 100] = 80
  assert.ok(regionDistance(page(), typed, 'query') > 3)
})

void test('a trailer over the tabs does not move them; the ring and the section do', () => {
  const still = page()
  const trailer = page([300, 14, 170, 70])
  assert.equal(regionDistance(still, trailer, 'tabs'), 0)
  assert.equal(regionDistance(still, trailer, 'section'), 0)
  // The ring's top edge on Elenco, and a line of the open section.
  assert.ok(regionDistance(still, page([98, 97, 36, 1]), 'tabs') > 3)
  assert.ok(regionDistance(still, page([72, 150, 60, 4]), 'section') > 3)
})

void test('the scroll bar, which fades on its own, is not the page changing', () => {
  // Three pixels at the right edge, as on the Fire Stick (#4878).
  const bar = page([477, 29, 3, 94])
  for (const region of ['screen', 'page', 'home', 'results', 'section'])
    assert.equal(regionDistance(page(), bar, region), 0, region)
  // A card cut by the edge is still seen.
  const card = page([440, 29, 40, 94])
  for (const region of ['screen', 'page', 'home', 'results'])
    assert.ok(regionDistance(page(), card, region) > 3, region)
})

void test("Início's scroll bar, inside the screen's edge, is not the page changing", () => {
  // The page ends 28 dp before the edge, and its bar is 4 dp wide.
  const bar = page([464, 14, 2, 94])
  for (const region of ['screen', 'page', 'home'])
    assert.equal(regionDistance(page(), bar, region), 0, region)
  // What changes right beside the bar is still seen, on both sides.
  for (const beside of [page([440, 29, 20, 94]), page([468, 29, 6, 94])])
    for (const region of ['screen', 'page', 'home'])
      assert.ok(regionDistance(page(), beside, region) > 3, region)
})

void test('only Back to Buscar ignores the results scroll bar', () => {
  const bar = page([469, 26, 3, 88])
  for (const route of ['search', 'search-results']) {
    const steps = ROUTES[route]!.filter(
      (step) => 'kind' in step && step.kind === 'back',
    )
    assert.equal(steps.length, route === 'search' ? 1 : 3)
    for (const step of steps) {
      assert.ok('kind' in step)
      for (const region of [step.response, step.ready]) {
        assert.ok(region)
        assert.equal(regionDistance(page(), bar, region), 0)
        for (const x of [193, 462, 474])
          assert.ok(regionDistance(page(), page([x, 30, 1, 80]), region) > 3)
      }
    }
  }
  for (const region of ['page', 'screen', 'results'])
    assert.ok(regionDistance(page(), bar, region) > 3)
})

void test('controls that hide are answered when their button leaves, whatever the film shows under it', () => {
  // The focused play button is a solid disc; the film moves under it.
  const shown = page([48, 232, 24, 24])
  const film = page([40, 220, 40, 14])
  const later = page([44, 240, 10, 30])
  assert.ok(commandDistance(shown, shown, later, '!toggle') > 3)
  assert.equal(commandDistance(film, shown, later, '!toggle'), 0)
  // Without the mark, the film's own motion never matches the end.
  assert.ok(commandDistance(film, shown, later, 'toggle') > 3)
})

void test('the time over a film is read by its digits, not by the picture under them', () => {
  // White strokes, three quarters opaque, on a picture of one brightness.
  const time = (picture: number, strokes: number[]) => {
    const frame = new Uint8Array(480 * 270).fill(picture)
    for (const x of strokes)
      for (let y = 218; y < 224; y++)
        frame[y * 480 + x] = picture + 0.75 * (255 - picture)
    return frame
  }
  const before = time(130, [29, 32, 36, 40])
  const answered = time(130, [29, 32, 37, 40])
  const end = time(30, [29, 32, 37, 40]) // the new picture came later
  assert.ok(commandDistance(before, before, end, 'elapsed') > 3)
  assert.ok(commandDistance(answered, before, end, 'elapsed') <= 3)
  // A picture that brightens to one side is not a stroke either.
  const slanted = answered.map((value, at) =>
    value === 130 ? 60 + 5 * ((at % 480) - 26) : value,
  )
  assert.ok(commandDistance(slanted, before, end, 'elapsed') <= 3)
})

void test('a small ring that moves is a large difference in its tile, not lost in the whole frame', () => {
  // A 64 x 32 frame in 16-pixel tiles; a 4 x 4 square turns white in one.
  const frame = { width: 64, height: 32 }
  const a = new Uint8Array(64 * 32)
  const b = new Uint8Array(64 * 32)
  for (let y = 20; y < 24; y++)
    for (let x = 40; x < 44; x++) b[y * 64 + x] = 255
  // 16 of the tile's 256 pixels moved by 255.
  assert.equal(tileDistance(a, b, frame, 16), (16 * 255) / 256)
  // Outside the watched box, the change does not count.
  assert.equal(tileDistance(a, b, frame, 16, { x: 0, y: 0, w: 32, h: 32 }), 0)
})

// Two dumps of `dumpsys gfxinfo <package> framestats` (Android 9) that share
// a frame; times in ns. The second frame was skipped (flags 1).
const header =
  'Flags,IntendedVsync,Vsync,OldestInputEvent,NewestInputEvent,HandleInputStart,AnimationStart,PerformTraversalsStart,DrawStart,SyncQueued,SyncStart,IssueDrawCommandsStart,SwapBuffers,FrameCompleted,DequeueBufferDuration,QueueBufferDuration,'
const row = (flags: number, vsync: number, input: number, done: number) =>
  `${flags},${vsync},${vsync},0,0,${input},${input + 1},${input + 2},${input + 3},${input + 4},${input + 5},${input + 6},${input + 7},${done},0,0,`
const dump = (...rows: string[]) =>
  [
    'Stats since: 1ns',
    '---PROFILEDATA---',
    header,
    ...rows,
    '---PROFILEDATA---',
    'View hierarchy:',
  ].join('\n')

void test("frame cost runs from the frame's input handling to its completion, each frame once", () => {
  const log = [
    dump(
      row(0, 1_000_000_000, 1_001_000_000, 1_005_000_000),
      row(1, 1_016_000_000, 1_016_500_000, 1_017_000_000),
    ),
    dump(
      row(0, 1_000_000_000, 1_001_000_000, 1_005_000_000),
      row(0, 1_033_000_000, 1_034_000_000, 1_054_000_000),
    ),
  ].join('\n')
  assert.deepEqual(readFrameStats(log), [
    { vsync: 1000, cost: 4 },
    { vsync: 1033, cost: 20 },
  ])
})

void test('the budget compares the mean with 1000/165 ms and the slowest 1%, rounded up in count, with 1000/60 ms', () => {
  // 150 frames: 148 of 5 ms and two of 40 ms. ceil(1.5) = 2 in the tail; the
  // mean, 5.47 ms, passes while the tail does not.
  const costs = [...Array.from({ length: 148 }, () => 5), 40, 40]
  assert.deepEqual(frameBudget(costs), {
    frames: 150,
    mean: (148 * 5 + 80) / 150,
    tail: 2,
    tailMean: 40,
    meanMet: true,
    tailMet: false,
  })
  assert.deepEqual(frameBudget([6, 6]), {
    frames: 2,
    mean: 6,
    tail: 1,
    tailMean: 6,
    meanMet: true,
    tailMet: true,
  })
})

void test('a route marks each measured key with what it watches, and keeps unmeasured keys out of the trials', () => {
  const plan = screenPlan('app/Main#0', 'app', [
    { shell: 'am force-stop app', pause: 1500 },
    { setup: ['left'] },
    { kind: 'menu', key: 'down', response: 'rail', window: 1000 },
    { kind: 'burst', keys: ['down', 'up'], response: 'rail' },
    { kind: 'launch', exec: 'am start -n app/.Main', window: 4000 },
  ])
  assert.equal(
    plan,
    [
      'clock',
      'mark trial 0 setup shell -',
      'exec am force-stop app',
      'wait 1500',
      'mark trial 1 setup left -',
      'down 21',
      'wait 45',
      'up 21',
      'wait 1200',
      'mark trial 2 menu down rail/screen',
      'down 20',
      'wait 45',
      'up 20',
      'wait 955',
      'exec dumpsys SurfaceFlinger --latency "app/Main#0"',
      'exec dumpsys gfxinfo app framestats | grep -E "^(Flags|[0-9]+,)"',
      'wait 300',
      'clock',
      'mark trial 3 burst down rail/screen',
      'down 20',
      'wait 45',
      'up 20',
      'wait 105',
      'mark trial 4 burst up rail/screen',
      'down 19',
      'wait 45',
      'up 19',
      'wait 1455',
      'exec dumpsys SurfaceFlinger --latency "app/Main#0"',
      'exec dumpsys gfxinfo app framestats | grep -E "^(Flags|[0-9]+,)"',
      'wait 300',
      'clock',
      'mark trial 5 launch exec screen/screen',
      'exec am start -n app/.Main',
      'wait 4000',
      'exec dumpsys SurfaceFlinger --latency "app/Main#0"',
      'exec dumpsys gfxinfo app framestats | grep -E "^(Flags|[0-9]+,)"',
      'wait 300',
      'clock',
    ].join('\n') + '\n',
  )
})
