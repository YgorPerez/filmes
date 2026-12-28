import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { episodesFocus, landFocus, menuFocus, startsFocus } from './tv-focus.ts'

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

void test('Back from a title section keeps the menu closed when its earlier focus arrives late', () => {
  let active = ''
  const menu = menuFocus(true, (key) => {
    active = key
  })
  const home = menu.item('today')
  // The section went away. Android passed through Home before the title
  // action took focus. React delivers the item's event after both moves.
  menu.moved('menu/today')
  assert.equal(active, 'today')
  menu.moved('')
  home.onFocus?.()
  assert.equal(active, '')
})

void test('the remote walks the menu without closing it between items and leaves for the page', () => {
  const shown: string[] = []
  const menu = menuFocus(true, (key) => shown.push(key))
  menu.moved('menu/today')
  menu.item('today').onBlur?.()
  menu.moved('menu/face')
  menu.moved('poster/0/film')
  assert.deepEqual(shown, ['today', 'face', ''])
})

void test('without the TV focus feed the keyboard still highlights and leaves a tab', () => {
  const shown: string[] = []
  const tab = menuFocus(false, (key) => shown.push(key)).item('today')
  tab.onFocus?.()
  tab.onBlur?.()
  assert.deepEqual(shown, ['today', ''])
})
