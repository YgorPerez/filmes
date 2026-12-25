import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { episodesFocus, landFocus, startsFocus } from './tv-focus.ts'

void test('only the TV gives a page a piece in focus; the phone waits for a touch or a key', () => {
  assert.equal(startsFocus(true, true), true)
  assert.equal(startsFocus(false, true), undefined)
  assert.equal(startsFocus(true, false), undefined)
  assert.equal(startsFocus(true), undefined)
})

void test('closing a menu puts the remote back on what opened it, and moves nothing on the phone', () => {
  let asked = 0
  const trigger = { requestTVFocus: () => asked++ }
  landFocus(false, trigger)
  assert.equal(asked, 0)
  landFocus(true, trigger)
  assert.equal(asked, 1)
  landFocus(true, null)
})

void test('choosing a season does not call the focus back to the top of the page, nor does a card that had it (#3473)', () => {
  assert.deepEqual(episodesFocus('opened', true), {
    play: true,
    choose: false,
    episode: false,
    first: false,
  })
  assert.equal(episodesFocus('opened', false).choose, true)
  assert.equal(episodesFocus('episode', true).episode, true)
  assert.equal(episodesFocus('range', true).first, true)
  for (const step of ['season', 'landed'] as const)
    for (const play of [true, false])
      assert.deepEqual(episodesFocus(step, play), {
        play: false,
        choose: false,
        episode: false,
        first: false,
      })
})
