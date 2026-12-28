import assert from 'node:assert/strict'
import test from 'node:test'
import { PHONE_ROUTES } from './phone-routes.ts'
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

void test('the player route opens a film from its start, never where someone stopped', () => {
  const route = JSON.stringify(PHONE_ROUTES.player!.steps(APP))
  assert.ok(route.includes('"words":"Assistir neste celular"'))
  assert.ok(!route.includes('Continuar'))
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
    JSON.stringify(step).includes('"tap":{"words":"Assistir neste celular"'),
  )
  assert.deepEqual(
    player.slice(plays - 2, plays).map((step) => 'guard' in step && step.guard),
    [{ words: 'The Matrix' }, { words: 'Assistir neste celular' }],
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
