import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { test } from 'node:test'
import { appVisit, comesBack } from './visit.ts'

function device() {
  const events = new EventEmitter()
  const visit = appVisit({
    addListener(event, listener) {
      const hear = (data: never) => listener(data)
      events.on(event, hear as () => void)
      return { remove: () => void events.off(event, hear as () => void) }
    },
  })
  return {
    visit,
    say: (event: string, data?: unknown) => events.emit(event, data),
  }
}

void test('the pages Android destroyed come back as she left them (#3633)', () => {
  const { visit } = device()
  assert.equal(visit.begun(), false)
  assert.equal(
    visit.last('screen', () => 'launch'),
    'launch',
  )
  visit.begin()
  visit.keep('screen', 'film')
  assert.equal(visit.begun(), true)
  assert.equal(
    visit.last('screen', () => 'launch'),
    'film',
  )
  // Kept as nothing is not the same as not kept.
  visit.keep('screen', undefined)
  assert.equal(
    visit.last('screen', () => 'launch'),
    undefined,
  )
})

void test('an app she closed starts from the beginning (#3633)', () => {
  const { visit, say } = device()
  visit.begin()
  visit.keep('screen', 'film')
  say('FinderPlaying', 'next')
  say('FinderClosed')
  assert.equal(visit.begun(), false)
  assert.equal(
    visit.last('screen', () => 'launch'),
    'launch',
  )
  const heard: string[] = []
  visit.listen<string>('FinderPlaying', (id) => heard.push(id))
  assert.deepEqual(heard, [])
})

void test('Back does not close the app while its pages are coming back (#3633)', () => {
  const { visit, say } = device()
  assert.equal(visit.returning(), false)
  const down = visit.begin()
  assert.equal(visit.returning(), false)
  down()
  assert.equal(visit.returning(), true)
  visit.begin()
  assert.equal(visit.returning(), false)
  down()
  say('FinderClosed')
  assert.equal(visit.returning(), false)
})

void test('what the player says with no page there waits for it, once (#3633)', () => {
  const { visit, say } = device()
  visit.begin()
  const heard: string[] = []
  const hear = (id: string) => void heard.push(id)
  const leave = visit.listen('FinderPlaying', hear)
  say('FinderPlaying', 'first')
  leave()
  say('FinderPlaying', 'second')
  say('FinderPlaying', 'third')
  assert.deepEqual(heard, ['first'])
  visit.listen('FinderPlaying', hear)()
  assert.deepEqual(heard, ['first', 'third'])
  visit.listen('FinderPlaying', hear)
  assert.deepEqual(heard, ['first', 'third'])
})

void test('a page on its way, or that failed, opens again as a launch (#3633)', () => {
  assert.equal(comesBack({ kind: 'shelf' }), true)
  assert.equal(comesBack({ kind: 'profiles' }), true)
  const pending = () => undefined
  assert.equal(comesBack({ kind: 'shelf', pending }), false)
  // A title a link opened, over the shelves of a launch.
  assert.equal(comesBack({ kind: 'shelf', film: {}, pending }), true)
  assert.equal(comesBack({ kind: 'start' }), false)
  assert.equal(comesBack({ kind: 'error' }), false)
})
