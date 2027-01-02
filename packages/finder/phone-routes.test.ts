import assert from 'node:assert/strict'
import test from 'node:test'
import {
  listsMore,
  PHONE_ROUTES,
  phoneRoute,
  type RouteChoice,
} from './phone-routes.ts'
import timing from './player-timing.json' with { type: 'json' }
import { phoneScreenPlan, planSeconds, regionBoxes } from './phone-screen.ts'

const APP = 'app.id'
const everywhere = Array.from({ length: 200 }, () => ({ x: 540, y: 1000 }))
const routes = Object.entries(PHONE_ROUTES)

void test('each route fits in one recording, with room for a slow start', () => {
  for (const [name, { steps, activity }] of routes) {
    const seconds = planSeconds(
      phoneScreenPlan(steps(APP), everywhere, APP, activity, 'Ana'),
    )
    assert.ok(seconds < 165, `${name} takes ${seconds} s`)
  }
})

void test('each route starts from a stopped app, so a rehearsal and its runs see the same screens', () => {
  for (const [name, { steps }] of routes) {
    const [first] = steps(APP)
    assert.ok(
      first && 'shell' in first && first.shell.includes('force-stop'),
      name,
    )
  }
})

void test('each trial looks at a region there is', () => {
  for (const [, { steps }] of routes)
    for (const step of steps(APP))
      if ('kind' in step)
        for (const region of [step.response, step.ready])
          if (region) assert.equal(regionBoxes(region).length, 1)
})

void test('a route changes a setting an even number of times, so it ends as it began', () => {
  const { steps } = PHONE_ROUTES.settings!
  const toggles = steps(APP).filter(
    (step) => 'kind' in step && step.kind === 'toggle',
  )
  assert.ok(toggles.length >= 10)
  assert.equal(toggles.length % 2, 0)
})

void test('no route aims at what would vote, leave a profile or sign out', () => {
  const aims = routes.flatMap(([, { steps }]) => JSON.stringify(steps(APP)))
  for (const words of [
    'Sair',
    'Votar',
    'Quero',
    'Não quero',
    'Remover',
    'Excluir',
  ])
    assert.ok(!aims.some((each) => each.includes(`"words":"${words}`)), words)
})

void test('no tap on Início lands on Continuar assistindo, whose cards play at once', () => {
  const taps = PHONE_ROUTES.shelves!.steps(APP).flatMap((step) =>
    'do' in step
      ? step.do.flatMap((act) => ('tap' in act ? [act.tap] : []))
      : [],
  )
  assert.ok(taps.length > 0)
  for (const target of taps)
    assert.ok(
      'id' in target && target.id === 'poster/1/',
      JSON.stringify(target),
    )
  for (const [flow, { steps }] of Object.entries(PHONE_ROUTES))
    for (const id of JSON.stringify(steps(APP)).match(/"id":"poster[^"]*"/g) ??
      [])
      assert.equal(id, '"id":"poster/1/"', flow)
})

void test('a page is moved to a rehearsed place by a wheel, never by a finger', () => {
  for (const [flow, { steps }] of Object.entries(PHONE_ROUTES))
    for (const step of steps('app'))
      if (!('kind' in step) && 'do' in step)
        assert.ok(!step.do.some((act) => 'drag' in act), flow)
})

void test("the player's buttons are touched where the native view centres them, before its controls hide", () => {
  const trials = PHONE_ROUTES.player!.steps(APP).flatMap((step) =>
    'kind' in step ? [step] : [],
  )
  // PlayerControls.kt: 84 dp of play, 36 dp of gap and 60 dp of skip, at 440 dpi.
  const away = (42 + 36 + 30) * 2.75
  const touched = (kind: string) =>
    trials
      .filter((step) => step.kind === kind)
      .flatMap((step) =>
        step.do.map((act) => 'tap' in act && 'x' in act.tap && act.tap),
      )
  assert.deepEqual(touched('pause')[0], { x: 1200, y: 540 })
  assert.deepEqual(touched('seek').slice(0, 2), [
    { x: 1200 + away, y: 540 },
    { x: 1200 - away, y: 540 },
  ])
  // A window and the readings after it, or the next touch only shows them.
  for (const { kind, window = 1500 } of trials)
    assert.ok(window + 500 < timing.controlsIdleMs, kind)
})

void test('no route touches the phone before it reads whose profile is open', () => {
  for (const [name, { steps }] of routes) {
    const all = steps(APP)
    const guard = all.findIndex((step) => 'guard' in step)
    const touch = all.findIndex((step) => 'do' in step)
    assert.ok(guard >= 0 && guard < touch, name)
    // The app does not start again after it.
    assert.ok(
      !all
        .slice(guard)
        .some(
          (step) => 'shell' in step && /am start|force-stop/.test(step.shell),
        ),
      name,
    )
  }
})

void test('no switch is touched before the screen shows it, and nothing plays but the test film', () => {
  const settings = PHONE_ROUTES.settings!.steps(APP)
  settings.forEach((step, at) => {
    if ('kind' in step && step.kind === 'toggle') {
      const before = settings[at - 1]
      assert.ok(before && 'guard' in before && before.guard !== 'profile')
    }
  })
  const player = PHONE_ROUTES.player!.steps(APP)
  const plays = player.findIndex((step) =>
    JSON.stringify(step).includes('"tap":{"x":540,"y":1606}'),
  )
  assert.deepEqual(
    player.slice(plays - 2, plays).map((step) => 'guard' in step && step.guard),
    [{ words: 'The Matrix' }, { play: { x: 540, y: 1606 } }],
  )
})

void test('a route looks whether another app came to the front after every step that touches', () => {
  for (const [name, { steps, activity }] of routes) {
    const lines = phoneScreenPlan(
      steps(APP),
      everywhere,
      APP,
      activity,
      'Ana',
    ).split('\n')
    // The toucher asks again right before each input, from here on.
    const front = lines.indexOf(`front ${APP}`)
    const input = /^(down|key) |input mouse/
    assert.ok(front >= 0, name)
    assert.ok(front < lines.findIndex((line) => input.test(line)), name)
    let looked = true
    for (const line of lines) {
      if (line.startsWith('guard ')) looked = true
      else if (line.startsWith('mark trial')) {
        assert.ok(looked, `${name}: ${line}`)
      } else if (/^(down|key) /.test(line)) looked = false
    }
    assert.ok(looked, name)
  }
})

// A rehearsal of the full `pages` route, each place told apart by its x.
const PAGES_PLACES = Array.from({ length: 16 }, (_, x) => ({ x, y: 1000 }))
/** What the toucher is told to do for a choice of the `pages` route. */
function pagesRun(choice: RouteChoice = {}, places = PAGES_PLACES) {
  const route = phoneRoute('pages', APP, choice, places)
  const script = phoneScreenPlan(
    route.steps,
    route.points,
    APP,
    undefined,
    'Ana',
  )
  const blocks = script.split(/^(?=mark trial )/m).slice(1)
  return {
    script,
    end: route.end,
    /** Each measured command, and how far the next step is from it. */
    measured: blocks.flatMap((block) => {
      const kind = block.split(' ')[3]!
      return kind === 'setup' ? [] : [{ kind, ms: planSeconds(block) * 1000 }]
    }),
    /** The x of every tap, in order. */
    taps: [...script.matchAll(/^down (\d+) /gm)].map((each) => Number(each[1])),
    backs: script.match(/^key 4$/gm)?.length ?? 0,
  }
}
const repeat = (count: number, kinds: string[]) =>
  Array.from({ length: count }, () => kinds).flat()
const kindsOf = (choice?: RouteChoice) =>
  pagesRun(choice).measured.map((each) => each.kind)
const SETTINGS_LOOP = [
  'open-settings',
  'open-playback',
  'back-playback',
  'back-settings',
]

void test('without a choice, the pages route is the 28 commands it always was, 3.2 s apart', () => {
  const { script, measured } = pagesRun()
  assert.deepEqual(
    measured.map((each) => each.kind),
    [
      ...repeat(4, ['open-shelf', 'back-shelf']),
      ...repeat(4, ['open-list', 'back-list']),
      ...repeat(3, SETTINGS_LOOP),
    ],
  )
  assert.ok(measured.every((each) => Math.round(each.ms) === 3200))
  assert.equal(
    script,
    phoneScreenPlan(
      PHONE_ROUTES.pages!.steps(APP),
      PAGES_PLACES,
      APP,
      undefined,
      'Ana',
    ),
  )
})

void test('the pages route measures only the kinds asked for, as many times as the full route', () => {
  assert.deepEqual(
    kindsOf({ kinds: ['open-list', 'back-list'] }),
    repeat(4, ['open-list', 'back-list']),
  )
  assert.deepEqual(
    kindsOf({ kinds: ['back-settings', 'open-shelf', 'open-settings'] }),
    [
      ...repeat(4, ['open-shelf']),
      ...repeat(3, ['open-settings', 'back-settings']),
    ],
  )
  assert.deepEqual(
    kindsOf({ kinds: ['open-playback'] }),
    repeat(3, ['open-playback']),
  )
  assert.throws(() => pagesRun({ kinds: ['open-sessao'] }), /open-sessao/)
  assert.throws(() => pagesRun({ kinds: [] }), /kind/)
  assert.throws(() => phoneRoute('menu', APP, { kinds: ['tab'] }), /pages/)
})

void test('a subset touches the places the full rehearsal found, and every opening has its return', () => {
  // Shelf cards 0-3, the Explorar tab 4, its cards 5-8, the Você tab 9, then
  // Ajustes and Reprodução by turns.
  for (const [kinds, taps, backs] of [
    [['open-shelf'], [0, 1, 2, 3], 4],
    [['back-list'], [4, 5, 6, 7, 8], 4],
    [['open-settings'], [9, 10, 12, 14], 3],
    // Reprodução is reached through Ajustes, which is not measured.
    [['back-playback'], [9, 10, 11, 12, 13, 14, 15], 6],
    [['open-shelf', 'open-settings'], [0, 1, 2, 3, 9, 10, 12, 14], 7],
  ] as const) {
    const run = pagesRun({ kinds: [...kinds] })
    assert.deepEqual(run.taps, taps, kinds.join())
    assert.equal(run.backs, backs, kinds.join())
  }
  assert.throws(() => pagesRun({}, PAGES_PLACES.slice(1)), /rehearse/)
})

void test('the pause is how far apart the measured commands are', () => {
  for (const pause of [1500, 2000, 3000])
    for (const kinds of [undefined, ['open-list', 'back-list']])
      for (const { kind, ms } of pagesRun({ pause, kinds }).measured)
        assert.equal(Math.round(ms), pause, kind)
  assert.ok(planSeconds(pagesRun({ pause: 1500 }).script) < 90)
  for (const pause of [0, 900, Number.NaN])
    assert.throws(() => pagesRun({ pause }), /pause/)
})

void test('the route says what the page it ends on shows', () => {
  const shelf = '<node resource-id="poster/1/2" />'
  const list = '<node content-desc="Buscar no Catálogo" />'
  const you = '<node text="Ajustes" />'
  // A lost Back leaves Ajustes up, whose title is the same word.
  const settings =
    '<node content-desc="Voltar para Você" />\n<node text="Ajustes" /><node text="Reprodução" />'
  for (const [kinds, page] of [
    [undefined, you],
    [['open-playback'], you],
    [['open-shelf', 'back-list'], list],
    [['open-shelf'], shelf],
  ] as const) {
    const { end } = pagesRun({ kinds: kinds && [...kinds] })
    for (const each of [shelf, list, you, settings])
      assert.equal(end?.test(each), each === page, `${kinds?.join()} ${each}`)
  }
})

void test('an app that asks who is watching is answered before the profile is read, and the shelf can be at another height', () => {
  // The face is looked at and then touched: two places more.
  const places = [{ x: 90, y: 900 }, { x: 91, y: 900 }, ...PAGES_PLACES]
  const choice = { asks: 'Ana', scroll: 880, kinds: ['open-shelf'] }
  const { script, taps } = pagesRun(choice, places)
  assert.deepEqual(taps, [91, 0, 1, 2, 3])
  assert.ok(script.indexOf('down 91 900') < script.indexOf('menu/you'))
  assert.match(script, /seq 5\)/)
  assert.doesNotMatch(
    pagesRun({ ...choice, scroll: 0 }, places).script,
    /seq [1-9]/,
  )
})

const control = (id: string, label: string, bounds: string) =>
  `<node resource-id="${id}" package="${APP}" content-desc="${label}" enabled="true" clickable="true" selected="true" bounds="${bounds}" />`
const home =
  control('menu/explore', 'Explorar', '[216,2178][432,2321]') +
  control('menu/you', 'Você', '[864,2178][1080,2321]') +
  control('', 'Ana', '[939,2190][1005,2256]')
const footer = control('grid/more', 'Mais resultados', '[44,1900][1036,2050]')
const grid = (page: number, end = true, x = 44) =>
  home +
  control('', `Private ${page} (2024), 95 min`, `[${x},1200][344,1650]`) +
  control('', `Secret ${page} (2025)`, '[360,1200][660,1650]') +
  (end ? footer : '')
const title = control('title-header', '', '[420,300][980,800]')
const sample = 'TOTAL PSS: 321000\nNative Heap: 95000\nGraphics: 10000\n'

function diagnostic(
  screens: string[],
  scripts: string[],
  memory = sample,
  restart = false,
) {
  let checks = 0
  return listsMore(
    APP,
    'Ana',
    (command, input) => {
      if (command === 'pidof ' + APP) return restart && checks++ ? '200' : '100'
      if (command === 'read') return screens.shift() ?? ''
      assert.equal(command, 'play')
      assert.ok(input)
      scripts.push(input)
      return (
        (input.includes('dumpsys meminfo') ? memory : '') +
        input
          .split('\n')
          .filter((line) => line.startsWith('mark '))
          .join('\n') +
        '\n'
      )
    },
    'read',
    'play',
  )
}

void test('lists-more measures three distinct footers in the same process, only after a verified return', () => {
  const scripts: string[] = []
  const log = diagnostic(
    [
      home,
      ...[1, 2, 3].flatMap((n) => [
        grid(n, false),
        grid(n),
        title,
        grid(n),
        ...(n < 3 ? [grid(n)] : []),
      ]),
    ],
    scripts,
  )
  const plan = scripts.join('')
  assert.doesNotMatch(log + plan, /Private|Secret|Ana/)
  assert.equal(plan.match(/force-stop/g)?.length, 1)
  assert.equal(plan.match(/input mouse scroll/g)?.length, 3)
  assert.equal(
    plan.match(/more tap grid\/grid\/end\ndown 540 1975/g)?.length,
    2,
  )
  assert.equal(plan.match(/open-title tap .*\ndown 194 1425/g)?.length, 3)
  assert.equal(plan.match(/return key .*\nkey 4/g)?.length, 3)
  assert.equal(log.match(/TOTAL PSS/g)?.length, 3)
  assert.ok(planSeconds(plan) + 15 * 3 < 165)
  assert.deepEqual(regionBoxes('grid'), [{ x: 165, y: 100, w: 263, h: 440 }])
})

void test('lists-more stops before another input on ambiguous, stale or missing evidence', () => {
  const first = [home, grid(1), title, grid(1)]
  for (const [screens, reason, touches] of [
    [[home.replace('Ana', 'Bob')], /profile/, 0],
    [[home, grid(1) + footer], /ambiguous/, 1],
    [
      [home, grid(1) + control('', 'Other', '[100,1300][330,1600]')],
      /unsafe/,
      1,
    ],
    [[home, grid(1), grid(1)], /did not open/, 2],
    [[home, grid(1), title, grid(1, true, 54)], /position/, 3],
    [[...first, grid(2)], /moved/, 3],
    [[...first, grid(1), grid(1)], /repeated/, 4],
  ] as const) {
    const scripts: string[] = []
    assert.throws(() => diagnostic([...screens], scripts), reason)
    assert.equal(scripts.join('').match(/^(down|key) /gm)?.length ?? 0, touches)
  }
  assert.throws(() => diagnostic(first, [], 'TOTAL PSS: 10'), /incomplete/)
  assert.throws(() => diagnostic([home], [], sample, true), /process changed/)
})

void test('lists-more bounds the search for a missing footer', () => {
  const scripts: string[] = []
  assert.throws(
    () => diagnostic([home, ...Array<string>(4).fill(grid(1, false))], scripts),
    /wheel limit/,
  )
  assert.equal(scripts.join('').match(/input mouse scroll/g)?.length, 3)
})
