import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { gone, nextVisits, NO_VISITS, type Visits } from './page-visits.ts'

type Screen = { name: string }
const at = (path: string | undefined, name = path ?? 'opening') => ({
  path,
  screen: { name },
  beside: true,
})
const go = (
  visits: Visits<Screen>,
  now: ReturnType<typeof at>,
  how: { cut?: boolean; nobody?: boolean } = {},
) => nextVisits(visits, now, { cut: false, nobody: false, ...how })

const home = go(NO_VISITS, at('/'))

await test('the first page comes with nothing to dissolve (#3958)', () => {
  assert.equal(home.current?.page?.path, '/')
  assert.equal(home.leaving, undefined)
})

await test('the page she left stays over the next one until it has dissolved (#3958)', () => {
  const you = go(home, at('/voce'))
  assert.equal(you.current?.page?.path, '/voce')
  assert.equal(you.leaving, home.current)
  const over = gone(you, home.current!.id)
  assert.equal(over.leaving, undefined)
  assert.equal(over.current, you.current)
})

await test('one that dissolved late takes nothing from the page that left after it', () => {
  const you = go(home, at('/voce'))
  const film = go(you, at('/filme/tt1'))
  assert.equal(film.leaving, you.current)
  assert.equal(gone(film, home.current!.id), film)
})

await test('back at once on the page she left, it is a new one and not the one dissolving', () => {
  const back = go(go(home, at('/voce')), at('/'))
  assert.equal(back.leaving?.page?.path, '/voce')
  assert.notEqual(back.current?.id, home.current?.id)
})

await test('a page on its way stands over hers, and both dissolve as one into what comes', () => {
  const opening = go(home, at(undefined))
  assert.equal(opening.current?.id, home.current?.id)
  assert.equal(opening.current?.page?.path, '/')
  assert.equal(opening.current?.onItsWay?.screen.name, 'opening')
  assert.equal(opening.leaving, undefined)
  const film = go(opening, at('/filme/tt1'))
  assert.equal(film.leaving, opening.current)
  assert.equal(film.current?.onItsWay, undefined)
})

await test('an opening she gives up leaves her on the same page', () => {
  const back = go(go(home, at(undefined)), at('/'))
  assert.equal(back.current?.id, home.current?.id)
  assert.equal(back.current?.onItsWay, undefined)
  assert.equal(back.leaving, undefined)
})

await test('the same page with another screen is drawn again, and dissolves into nothing', () => {
  const again = go(home, at('/', 'more'))
  assert.equal(again.current?.id, home.current?.id)
  assert.equal(again.current?.page?.screen.name, 'more')
  assert.equal(again.leaving, undefined)
})

await test('nothing new keeps the very same visits', () => {
  const now = at('/')
  const once = go(NO_VISITS, now)
  assert.equal(go(once, { ...now }), once)
})

await test('with the animations off, or the player over the app, the page changes at once', () => {
  assert.equal(go(home, at('/voce'), { cut: true }).leaving, undefined)
  // Nor does one that was dissolving stay on.
  const you = go(home, at('/voce'))
  assert.equal(go(you, at('/filme/tt1'), { cut: true }).leaving, undefined)
})

await test('nothing of whoever left stays, on the page or dissolving (#3671)', () => {
  const you = go(home, at('/voce'))
  const wait = go(you, at(undefined), { nobody: true })
  assert.equal(wait.current?.page, undefined)
  assert.equal(wait.leaving, undefined)
  const next = go(wait, at('/'))
  assert.equal(next.leaving?.page, undefined)
  assert.notEqual(next.current?.id, home.current?.id)
})

await test('turning off motion cuts both a pending skeleton fade and the leaving page', () => {
  const pending = at(undefined)
  const waiting = go(go(home, at('/voce')), pending)
  assert.equal(waiting.current?.waits, true)
  const still = go(waiting, pending, { cut: true })
  assert.equal(still.current?.waits, false)
  assert.equal(still.current?.page, waiting.current?.page)
  assert.equal(still.leaving, undefined)
  assert.equal(go(still, pending, { cut: true }), still)
})
