import assert from 'node:assert/strict'
import test from 'node:test'
import {
  caretBox,
  findOnScreen,
  judgePhone,
  phoneScreenPlan,
  planSeconds,
  regionBoxes,
  SQUARE,
  squareDistance,
} from './phone-screen.ts'

/** Between any two steps: is the app still the one in front? */
const FRONT = "guard dumpsys window | grep -q 'mCurrentFocus=.* app[.]id/'"

const node = (
  bounds: string,
  { words = '', said = '', id = '', clickable = true } = {},
) =>
  `<node index="0" text="${words}" resource-id="${id}" class="android.view.View" content-desc="${said}" clickable="${clickable}" enabled="true" bounds="${bounds}" />`
const dump = (...nodes: string[]) =>
  `<?xml version='1.0' encoding='UTF-8'?><hierarchy rotation="0">${nodes.join('')}</hierarchy>`

void test('a target is found by its words, its id or its size, and aimed at its middle', () => {
  const screen = dump(
    node('[0,2178][216,2321]', { said: 'Início' }),
    node('[40,900][240,960]', {
      words: 'Elenco &amp; equipe',
      clickable: false,
    }),
    node('[44,1000][344,1450]', { id: 'poster/0/tt1' }),
    node('[360,1000][660,1450]', { id: 'poster/0/tt2' }),
    node('[44,300][1036,420]', { said: 'Filtros' }),
  )
  assert.deepEqual(findOnScreen(screen, { words: 'Início' }), {
    x: 108,
    y: 2250,
  })
  assert.deepEqual(findOnScreen(screen, { words: 'Elenco & equipe' }), {
    x: 140,
    y: 930,
  })
  assert.deepEqual(findOnScreen(screen, { id: 'poster/', nth: 1 }), {
    x: 510,
    y: 1225,
  })
  // A card without an id: the first thing to tap at least 220 px tall.
  assert.deepEqual(findOnScreen(screen, { tall: 220 }), { x: 194, y: 1225 })
})

void test('a target cut by the tab bar or the edge is aimed at where it shows, and one out of sight is not found', () => {
  const screen = dump(
    node('[900,1000][1200,1450]', { id: 'poster/0/tt3' }),
    node('[44,2100][344,2550]', { id: 'poster/1/tt4' }),
    node('[44,2300][344,2350]', { id: 'poster/2/tt5' }),
  )
  assert.deepEqual(findOnScreen(screen, { id: 'poster/0' }), {
    x: 990,
    y: 1225,
  })
  assert.deepEqual(findOnScreen(screen, { id: 'poster/1' }), {
    x: 194,
    y: 2131,
  })
  assert.equal(findOnScreen(screen, { id: 'poster/2' }), undefined)
  assert.equal(findOnScreen(screen, { words: 'Sair' }), undefined)
})

const trialLines = (script: string) =>
  script.split('\n').filter((line) => !/^(exec|clock|$)/.test(line))

void test('a measured tap is marked with what to look at and touches where the rehearsal found it', () => {
  const script = phoneScreenPlan(
    [
      { do: [{ tap: { words: 'Explorar' } }], pause: 3000 },
      { kind: 'open-title', do: [{ tap: { tall: 220 } }], response: 'page' },
      { kind: 'back', do: [{ key: 4 }], window: 900 },
    ],
    [
      { x: 324, y: 2285 },
      { x: 194, y: 900 },
    ],
    'app.id',
  )
  assert.deepEqual(trialLines(script), [
    'mark trial 0 setup - -',
    'down 324 2285',
    'wait 50',
    'up 324 2285',
    'wait 3000',
    FRONT,
    'mark trial 1 open-title tap page/app/end',
    'down 194 900',
    'wait 50',
    'up 194 900',
    'wait 1450',
    FRONT,
    'wait 300',
    'mark trial 2 back key app/app/end',
    'key 4',
    'wait 900',
    FRONT,
    'wait 300',
  ])
  // Each measured trial ends with its readings; the setup has none.
  assert.equal(
    script.match(/exec dumpsys gfxinfo app\.id framestats/g)?.length,
    2,
  )
})

void test('a burst is one trial whose taps come before the screen can answer', () => {
  const script = phoneScreenPlan(
    [
      {
        kind: 'redirect',
        do: [{ tap: { words: 'A' } }, { tap: { words: 'B' } }],
        every: 120,
      },
    ],
    [
      { x: 1, y: 2 },
      { x: 3, y: 4 },
    ],
    'app.id',
  )
  assert.deepEqual(trialLines(script), [
    'mark trial 0 redirect tap app/app/end',
    'down 1 2',
    'wait 50',
    'up 1 2',
    'wait 70',
    'down 3 4',
    'wait 50',
    'up 3 4',
    'wait 1450',
    FRONT,
    'wait 300',
  ])
})

void test('a drag follows the finger, and one that rests lifts it without a throw', () => {
  const script = phoneScreenPlan(
    [
      {
        kind: 'drag',
        do: [{ drag: { x: 540, y: 1000 }, by: [0, -100], ms: 40, rest: true }],
        answer: 'change',
      },
    ],
    [],
    'app.id',
  )
  assert.deepEqual(trialLines(script), [
    'mark trial 0 drag drag app/app/change',
    'down 540 1000',
    'wait 8',
    'move 540 980',
    'wait 8',
    'move 540 960',
    'wait 8',
    'move 540 940',
    'wait 8',
    'move 540 920',
    'wait 8',
    'move 540 900',
    ...Array.from({ length: 20 }, () => ['wait 8', 'move 540 900']).flat(),
    'up 540 900',
    'wait 1500',
    FRONT,
    'wait 300',
  ])
})

void test('a route that lacks a target the rehearsal should have found is refused', () => {
  assert.throws(
    () => phoneScreenPlan([{ do: [{ tap: { words: 'A' } }] }], [], 'app.id'),
    /rehears/,
  )
})

void test('the length of a script counts its waits and its readings', () => {
  assert.equal(planSeconds('wait 1500\nexec a\nexec b\nwait 500\n'), 2.2)
})

void test('a throw is read while it still moves, before SurfaceFlinger forgets its first frames', () => {
  const script = phoneScreenPlan(
    [
      {
        kind: 'fling',
        do: [{ drag: { x: 540, y: 1600 }, by: [0, -8], ms: 8 }],
        window: 2500,
      },
    ],
    [],
    'app.id',
  )
  const lines = script.split('\n').slice(5)
  assert.deepEqual(
    lines.flatMap((line) =>
      line.startsWith('wait')
        ? [line]
        : line.includes('--latency')
          ? ['read']
          : [],
    ),
    ['wait 900', 'read', 'wait 900', 'read', 'wait 700', 'read', 'wait 300'],
  )
})

// How far the regions of a frame are from the settled frame before the
// input (`start`, `was`) and from the trial's last (`end`, `response`).
const look = (at: number, was: number, response: number, end = response) => ({
  at,
  present: at + 2,
  start: was,
  was,
  end,
  response,
})

void test('a burst is answered by where it comes to rest, counted from its last tap', () => {
  // Taps at 1000 and 1120. The first tab shows, then the second one stays.
  const looks = [
    look(990, 0, 30),
    look(1060, 20, 25),
    look(1180, 30, 0, 12),
    look(1400, 30, 0),
  ]
  assert.deepEqual(judgePhone([1000, 1120], 'end', looks), {
    verdict: 'answered',
    firstChange: 62,
    response: 62,
    settled: 282,
  })
})

void test('where the picture goes on moving, the first change after the input answers it', () => {
  // The film plays on: no frame looks like the last one until the end.
  const looks = [
    look(990, 0, 40),
    look(1010, 1, 40),
    look(1050, 9, 35),
    look(1100, 20, 20),
    look(1200, 40, 0),
  ]
  assert.deepEqual(judgePhone([1000], 'change', looks), {
    verdict: 'answered',
    firstChange: 52,
    response: 52,
    settled: 202,
  })
  const still = [look(990, 0, 0), look(1100, 0, 0)]
  assert.equal(judgePhone([1000], 'change', still).verdict, 'unchanged')
})

void test('a region of the phone is found in the recorded square, upright or on its side', () => {
  // The square is 1200 of 2400: a quarter of the phone's pixels, with bands of
  // 165 at the sides of an upright phone and over and under one on its side.
  assert.deepEqual(regionBoxes('tabs'), [{ x: 165, y: 540, w: 270, h: 43 }])
  const [bar] = regionBoxes('player-bar')
  assert.ok(bar!.y >= 165 && bar!.y + bar!.h <= 435 && bar!.w > 435)
})

void test('a tab lit in the bar changes the tabs and not the page', () => {
  const before = new Uint8Array(SQUARE * SQUARE)
  const after = new Uint8Array(before)
  // The 88 x 8 px line over the tab in use.
  for (let y = 541; y < 543; y++)
    after.fill(200, y * SQUARE + 235, y * SQUARE + 257)
  assert.ok(squareDistance(before, after, 'tabs') > 3)
  assert.equal(squareDistance(before, after, 'page'), 0)
})

void test('the scroll bar at the edge, which fades on its own, is not the page changing', () => {
  const before = new Uint8Array(SQUARE * SQUARE)
  const after = before.slice()
  // The last 20 of the phone's 1080 pixels, a quarter of that in the square.
  for (let y = 100; y < 300; y++)
    after.fill(255, y * SQUARE + 430, y * SQUARE + 435)
  for (const region of ['app', 'page', 'top', 'results', 'middle'])
    assert.equal(squareDistance(before, after, region), 0, region)
})

void test('a finger at rest goes on reporting its place before it lifts', () => {
  const lines = phoneScreenPlan(
    [
      {
        do: [
          { drag: { x: 540, y: 1900 }, by: [0, -1100], ms: 400, rest: true },
        ],
      },
    ],
    [],
    'app',
  ).split('\n')
  const lift = lines.indexOf('up 540 800')
  const held = lines.slice(lines.indexOf('move 540 800'), lift)
  // Android reads a finger's speed from its last 100 ms.
  const waits = held.flatMap((line) =>
    line.startsWith('wait ') ? [Number(line.slice(5))] : [],
  )
  assert.ok(waits.reduce((sum, wait) => sum + wait, 0) >= 100)
  assert.ok(Math.max(...waits) <= 16)
})

void test('the blinking caret of a field is told from a letter, and left out', () => {
  const at = (x: number, w: number, from?: Uint8Array) => {
    const frame = from ? from.slice() : new Uint8Array(SQUARE * SQUARE)
    for (let y = 40; y < 54; y++)
      frame.fill(220, y * SQUARE + x, y * SQUARE + x + w)
    return frame
  }
  const typed = at(190, 6)
  const caret = at(198, 2, typed)
  const box = caretBox(typed, caret, 'field')
  assert.deepEqual(box, { x: 198, y: 40, w: 2, h: 14 })
  assert.ok(squareDistance(typed, caret, 'field') > 3)
  assert.equal(squareDistance(typed, caret, 'field', box), 0)
  // The letter itself still counts, with the caret on or off.
  const empty = new Uint8Array(SQUARE * SQUARE)
  assert.ok(squareDistance(empty, caret, 'field', box) > 3)
  assert.equal(caretBox(empty, typed, 'field'), undefined)
})
