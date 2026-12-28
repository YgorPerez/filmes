import assert from 'node:assert/strict'
import test from 'node:test'
import timing from './player-timing.json' with { type: 'json' }
import { PLAYER_ROUTES, ROUTES } from './tv-routes.ts'
import type { KeyName } from './tv-screen.ts'

/** What the recorder adds after a trial's window: the two dumps (1.3 s in
 * #4407) and the pause after them. */
const AFTER_WINDOW_MS = 1600
const SEEK_SETTLE_MS = 500

/** The player's controls as PlayerControls.kt and ViewingActivity.kt move
 * them: OK over hidden controls only shows them, OK again plays or pauses,
 * the arrows over hidden controls move the title, and Back leaves the player
 * unless the film plays with the controls up. */
function player(route: string) {
  let shown = false
  let playing = true
  let idleAt = Infinity
  let now = 0
  const press = (key: KeyName) => {
    if (now >= idleAt) shown = false
    if (key === 'back') {
      assert.ok(shown && playing, `${route}: Back at ${now} ms leaves`)
      shown = false
      idleAt = Infinity
      return
    }
    if (key === 'select') {
      if (shown) playing = !playing
    } else {
      assert.ok(key === 'left' || key === 'right', `${route}: ${key}`)
      assert.ok(!playing, `${route}: a seek is judged on a still picture`)
    }
    shown = true
    idleAt = now + timing.controlsIdleMs
  }
  for (const step of ROUTES[route] ?? []) {
    if ('shell' in step) {
      assert.doesNotMatch(step.shell, /am |HOME|force-stop/)
      now += step.pause ?? 0
      continue
    }
    if ('setup' in step) {
      for (const key of step.setup) {
        press(key)
        now += step.pause ?? 1200
      }
      continue
    }
    const keys = step.keys ?? [step.key ?? step.hold!]
    keys.forEach((key, at) => {
      if (at > 0) now += 150
      press(key)
    })
    if (step.hold) {
      now += step.ms ?? 1000
      // Each repeat, and letting go, keep the controls up.
      idleAt = now + timing.controlsIdleMs
    }
    const last = step.hold ? now + SEEK_SETTLE_MS : now
    now += (step.window ?? 1500) + AFTER_WINDOW_MS
    if (step.kind !== 'hide')
      assert.ok(
        now - last < timing.controlsIdleMs,
        `${route}: the controls hide by themselves inside ${step.kind}`,
      )
  }
  return { shown: shown && now < idleAt, playing, seconds: now / 1000 }
}

for (const route of PLAYER_ROUTES)
  void test(`${route} never leaves the player, and ends with the film playing and the controls away`, () => {
    const end = player(route)
    assert.equal(end.playing, true)
    assert.equal(end.shown, false)
    // The recorder stops at 180 s.
    assert.ok(end.seconds < 170, `${end.seconds} s`)
  })
