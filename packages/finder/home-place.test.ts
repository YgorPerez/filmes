import { strict as assert } from 'node:assert'
import { test, type TestContext } from 'node:test'
import { homePlace, restsOn, restsUntil } from './home-place.ts'

const card = (id: string, index = 0) => ({
  id,
  row: 'para-voce',
  number: 0,
  index,
})

void test('a card she only passes with the arrow held is told from one she steps to (#3955)', (t) => {
  t.mock.timers.enable({ apis: ['Date'] })
  const place = homePlace()
  t.mock.timers.tick(5000)
  place.onCard(card('irlandes'))
  assert.equal(place.passing(), false)
  t.mock.timers.tick(100)
  place.onCard(card('ela'))
  assert.equal(place.passing(), true)
  // The press on it tells its place again, and is no step.
  t.mock.timers.tick(1000)
  place.onCard(card('ela'))
  place.onCard(card('chegada'))
  assert.equal(place.passing(), false)
})

void test('the arrow held is told to have stopped, once, on the last card (#3963)', (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] })
  const place = homePlace()
  t.mock.timers.tick(5000)
  place.onCard(card('irlandes'))
  for (const id of ['ela', 'chegada', 'lua']) {
    t.mock.timers.tick(100)
    place.onCard(card(id))
  }
  let told = 0
  place.onStepOrStop(() => told++)
  t.mock.timers.tick(249)
  assert.equal(place.passing(), true)
  assert.equal(told, 0)
  t.mock.timers.tick(1)
  assert.equal(place.passing(), false)
  t.mock.timers.tick(1000)
  assert.equal(told, 1)
  // On another page nothing is left to tell.
  place.onCard(card('ela'))
  t.mock.timers.tick(100)
  place.onCard(card('chegada'))
  place.left()
  t.mock.timers.tick(1000)
  assert.equal(told, 3)
})

void test('two quick presses are two steps, and only a key that repeats is held (#3963)', (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] })
  const place = homePlace()
  t.mock.timers.tick(5000)
  place.onCard(card('irlandes'))
  for (const id of ['ela', 'chegada']) {
    t.mock.timers.tick(100)
    place.onArrow()
    place.onCard(card(id))
    assert.equal(place.passing(), false, id)
  }
  assert.deepEqual(place.cameFrom(), card('ela'))
  // The last press goes on: the key repeats.
  t.mock.timers.tick(100)
  place.onCard(card('lua'))
  assert.equal(place.passing(), true)
})

void test('a step moves from the card before it, unless it is too quick or the page just opened (#3957)', (t) => {
  t.mock.timers.enable({ apis: ['Date'] })
  const place = homePlace()
  t.mock.timers.tick(5000)
  place.onCard(card('irlandes'))
  assert.equal(place.cameFrom(), undefined, 'the page opens still')
  t.mock.timers.tick(1000)
  place.onCard(card('ela', 1))
  assert.deepEqual(place.cameFrom(), card('irlandes'))
  // The card drawn again later does not move again.
  t.mock.timers.tick(300)
  assert.equal(place.cameFrom(), undefined)
  place.onCard(card('chegada', 2))
  t.mock.timers.tick(50)
  place.onCard(card('lua', 3))
  assert.equal(place.cameFrom(), undefined, 'the arrow is held')
  // She comes back to the page on another card.
  t.mock.timers.tick(1000)
  place.left()
  place.onCard(card('ela', 1))
  assert.equal(place.cameFrom(), undefined)
})

void test('Início comes back to the same card, shelf and scroll', () => {
  const place = homePlace()
  assert.equal(place.last(), undefined)
  place.onCard(card('irlandes'))
  place.onCard({ id: 'ela', row: 'leve', number: 1, index: 4 })
  place.scrolledDown(320)
  place.scrolledAlong('leve', 210)
  assert.deepEqual(place.last(), {
    id: 'ela',
    row: 'leve',
    number: 1,
    index: 4,
  })
  assert.equal(place.down(), 320)
  assert.equal(place.along('leve'), 210)
  assert.equal(place.along('para-voce'), 0)
})

void test('another person starts at the top', () => {
  const place = homePlace()
  place.onCard(card('ela', 3))
  place.scrolledDown(320)
  place.scrolledAlong('para-voce', 90)
  place.clear()
  assert.equal(place.last(), undefined)
  assert.equal(place.down(), 0)
  assert.equal(place.along('para-voce'), 0)
})

/** The still moment before the trailer of `ela`, on a clock the test moves. */
function still(t: TestContext) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const place = homePlace()
  let rested = 0
  const stop = restsOn(place, 'ela', 1500, () => rested++)
  return {
    place,
    rested: () => rested,
    stop,
    wait: (ms: number) => t.mock.timers.tick(ms),
  }
}

void test('nothing of a trailer before the remote is on its card (#3481)', (t) => {
  const { place, rested, wait } = still(t)
  wait(10_000)
  assert.equal(rested(), 0)
  // The menu is no title.
  place.toMenu(true)
  wait(10_000)
  assert.equal(rested(), 0)
  place.onCard(card('ela'))
  wait(1499)
  assert.equal(rested(), 0)
  wait(1)
  assert.equal(rested(), 1)
  wait(10_000)
  assert.equal(rested(), 1)
})

void test('each step of the remote starts the still moment over', (t) => {
  const { place, rested, wait } = still(t)
  // To the side and back, faster than she rests.
  for (let step = 0; step < 20; step++) {
    place.onCard(card(step % 2 ? 'oppenheimer' : 'ela'))
    wait(200)
  }
  assert.equal(rested(), 0)
  place.onCard(card('ela'))
  wait(1000)
  // The sheet closes: the remote is on the card again.
  place.toMenu(false)
  wait(1000)
  assert.equal(rested(), 0)
  wait(500)
  assert.equal(rested(), 1)
})

void test('in the menu no trailer starts, and the card she comes back to counts again (#3956)', (t) => {
  const { place, rested, wait } = still(t)
  place.onCard(card('ela'))
  wait(1000)
  place.toMenu(true)
  assert.equal(place.isOn('ela'), false)
  wait(10_000)
  assert.equal(rested(), 0)
  place.onCard(card('ela'))
  assert.equal(place.isOn('ela'), true)
  wait(1499)
  assert.equal(rested(), 0)
  wait(1)
  assert.equal(rested(), 1)
})

void test('off the cards, as on the button of Sessão de hoje, no trailer plays, until she is back on one', (t) => {
  const { place, rested, wait } = still(t)
  place.onCard(card('ela'))
  wait(1000)
  place.offCards()
  // The TV says each move of the focus that is not to the menu.
  place.toMenu(false)
  assert.equal(place.isOn('ela'), false)
  wait(10_000)
  assert.equal(rested(), 0)
  place.onCard(card('ela'))
  assert.equal(place.isOn('ela'), true)
  wait(1500)
  assert.equal(rested(), 1)
})

void test('Início has the remote once it reaches a card, until she leaves', () => {
  const place = homePlace()
  assert.equal(place.landed(), false)
  place.onCard(card('ela'))
  assert.equal(place.landed(), true)
  place.left()
  assert.equal(place.landed(), false)
})

void test('resting on another title starts no trailer of the one before', (t) => {
  const { place, rested, wait } = still(t)
  place.onCard(card('ela'))
  wait(1000)
  place.onCard(card('oppenheimer'))
  wait(10_000)
  assert.equal(rested(), 0)
})

void test('back on Início, the still moment waits for the remote to land again', (t) => {
  const { place, rested, stop, wait } = still(t)
  place.onCard(card('ela'))
  stop()
  place.left()
  // The page she comes back to, on the card she left.
  let again = 0
  restsOn(place, 'ela', 1500, () => again++)
  wait(10_000)
  assert.deepEqual([rested(), again], [0, 0])
  assert.equal(place.last()?.id, 'ela')
  place.onCard(card('ela'))
  wait(1500)
  assert.deepEqual([rested(), again], [0, 1])
})

/** The lookup of the trailer of `ela`, which the test answers (#4004). */
function lookup(t: TestContext) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const place = homePlace()
  let asked = 0
  let answer: (trailer?: string) => void = () => undefined
  const answered = new Promise<string | undefined>((done) => (answer = done))
  const found: string[] = []
  const stop = restsUntil(place, 'ela', 1500, {
    find: () => {
      asked++
      return answered
    },
    found: (trailer) => found.push(trailer),
  })
  return {
    place,
    stop,
    found,
    asked: () => asked,
    answer: async (trailer?: string) => {
      answer(trailer)
      await answered
    },
    wait: async (ms: number) => {
      t.mock.timers.tick(ms)
      await Promise.resolve()
    },
  }
}

void test('a card she passes asks nothing, and one she rests on asks at the end of the rest (#4004)', async (t) => {
  const { place, asked, found, answer, wait } = lookup(t)
  place.onCard(card('ela'))
  await wait(1499)
  place.onCard(card('oppenheimer'))
  await wait(10_000)
  assert.equal(asked(), 0)
  place.onCard(card('ela'))
  await wait(1500)
  assert.equal(asked(), 1)
  assert.deepEqual(found, [])
  await answer('trailer')
  assert.deepEqual(found, ['trailer'])
})

void test('an answer that comes after she left the card waits for her next rest on it', async (t) => {
  const { place, found, answer, wait } = lookup(t)
  place.onCard(card('ela'))
  await wait(1500)
  place.onCard(card('oppenheimer'))
  await answer('trailer')
  assert.deepEqual(found, [])
  place.onCard(card('ela'))
  await wait(1499)
  assert.deepEqual(found, [])
  await wait(1)
  assert.deepEqual(found, ['trailer'])
})

void test('no trailer, and an answer after the page went, tell nothing', async (t) => {
  const none = lookup(t)
  none.place.onCard(card('ela'))
  await none.wait(1500)
  await none.answer()
  assert.deepEqual(none.found, [])
  t.mock.timers.reset()
  const gone = lookup(t)
  gone.place.onCard(card('ela'))
  await gone.wait(1500)
  gone.stop()
  await gone.answer('trailer')
  assert.deepEqual(gone.found, [])
})

void test('the card opens as the held arrow comes up, wherever its news was (#4277)', (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] })
  const place = homePlace()
  let told = 0
  const hold = (ids: string[]) => {
    t.mock.timers.tick(5000)
    place.onArrow()
    for (const id of ids) {
      place.onCard(card(id))
      t.mock.timers.tick(50)
    }
  }
  hold(['irlandes', 'ela', 'chegada'])
  assert.equal(place.passing(), true)
  const stop = place.onStepOrStop(() => told++)
  place.onArrowUp()
  assert.equal(place.passing(), false)
  assert.equal(told, 1)
  // The last card may tell of itself after the key.
  place.onCard(card('lua'))
  assert.equal(place.passing(), false)
  t.mock.timers.tick(1000)
  assert.equal(told, 2)
  stop()
  // The next arrow held passes the cards again.
  hold(['irlandes', 'ela', 'chegada'])
  assert.equal(place.passing(), true)
})

void test('the first repeat after the Fire Stick delay passes the card until release (#4316)', (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] })
  const place = homePlace()
  place.onCard(card('ela'))
  place.onArrow()
  place.onCard(card('lua'))
  assert.equal(place.passing(), false)
  t.mock.timers.tick(500)
  place.onCard(card('chegada'))
  assert.equal(place.passing(), true)
  assert.equal(place.cameFrom(), undefined)
  place.onArrowUp()
  assert.equal(place.passing(), false)
  assert.equal(place.last()?.id, 'chegada')
  place.onArrow()
  place.onCard(card('ela'))
  assert.equal(place.passing(), false)
})

void test('cards hear the close and reopen once each while focus keeps moving (#4316)', (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] })
  const place = homePlace()
  const changes: (string | undefined)[] = []
  const steps: string[] = []
  const stop = place.onOpenChange(() =>
    changes.push(place.passing() ? undefined : place.last()?.id),
  )
  place.onStep(() => steps.push(place.last()!.id))
  place.onArrow()
  place.onCard(card('ela'))
  t.mock.timers.tick(500)
  for (const id of ['lua', 'chegada', 'irlandes']) {
    place.onCard(card(id))
    t.mock.timers.tick(50)
  }
  assert.deepEqual(steps, ['ela', 'lua', 'chegada', 'irlandes'])
  assert.deepEqual(changes, ['ela', undefined])
  place.onArrowUp()
  t.mock.timers.tick(500)
  assert.deepEqual(changes, ['ela', undefined, 'irlandes'])
  stop()
  place.onArrow()
  place.onCard(card('lua'))
  assert.equal(changes.length, 3)
})

void test('the initial Home stays still until navigation and a full rest (#5885)', (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] })
  const place = homePlace()
  const tick = (ms: number) => t.mock.timers.tick(ms)
  let mounted = 0
  const mount = () => mounted++
  place.onCard(card('ela'))
  const leave = place.restForTrailer('ela', 1500, mount)
  tick(30_000)
  assert.equal(mounted, 0)
  place.onArrow()
  place.onCard(card('lua'))
  leave()
  place.onArrowUp()
  const cancel = place.restForTrailer('lua', 1500, mount)
  tick(2100)
  place.onArrow()
  place.onCard(card('ela'))
  cancel()
  place.onArrowUp()
  // The lookup used the first half of the rest.
  tick(1500)
  const stop = place.restForTrailer('ela', 0, mount)
  tick(1499)
  assert.equal(mounted, 0)
  tick(1)
  assert.equal(mounted, 1)
  stop()
  place.onArrow()
  place.onCard(card('lua'))
  const next = place.restForTrailer('lua', 1500, mount)
  tick(1500)
  assert.equal(mounted, 2)
  next()
  place.clear()
  place.onCard(card('ela'))
  place.restForTrailer('ela', 1500, mount)
  tick(10_000)
  assert.equal(mounted, 2)
})

void test('leaving the card cancels the first preview and a return starts a fresh rest', (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] })
  const place = homePlace()
  place.onArrow()
  place.onCard(card('ela'))
  let mounted = 0
  const stop = place.restForTrailer('ela', 1500, () => mounted++)
  t.mock.timers.tick(2800)
  place.toMenu(true)
  t.mock.timers.tick(5000)
  place.onCard(card('ela'))
  t.mock.timers.tick(2999)
  assert.equal(mounted, 0)
  t.mock.timers.tick(1)
  assert.equal(mounted, 1)
  stop()
})
