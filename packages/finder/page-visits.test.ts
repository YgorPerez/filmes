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
  how: {
    cut?: boolean
    nobody?: boolean
    whose?: string
    backs?: number
  } = {},
) =>
  nextVisits(visits, now, {
    cut: false,
    nobody: false,
    whose: visits.whose,
    backs: visits.backs,
    ...how,
  })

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

/** Back from the page she is on. */
const back = (
  visits: Visits<Screen>,
  now: ReturnType<typeof at>,
  how: { cut?: boolean; nobody?: boolean; whose?: string } = {},
) => go(visits, now, { ...how, backs: (visits.backs ?? 0) + 1 })

const film = go(home, at('/filme/tt1'))
const filmAlone = gone(film, home.current!.id)

await test('Back finds the page she left as it was, and not a new one (#4877)', () => {
  assert.equal(filmAlone.kept, home.current)
  const again = back(filmAlone, at('/', 'home again'))
  assert.equal(again.current?.id, home.current?.id)
  assert.equal(again.current?.page?.screen.name, 'home again')
  assert.equal(again.leaving, filmAlone.current)
  assert.equal(again.kept, undefined)
})

await test('the page kept is found with the animations off too', () => {
  const still = go(home, at('/filme/tt1'), { cut: true })
  const again = back(still, at('/'), { cut: true })
  assert.equal(again.current?.id, home.current?.id)
  assert.equal(again.leaving, undefined)
})

await test('only Back finds it: the same page from the menu is a new one', () => {
  const chosen = go(filmAlone, at('/'))
  assert.notEqual(chosen.current?.id, home.current?.id)
  assert.equal(chosen.kept, filmAlone.current)
})

await test('one still dissolving is not found, and Back draws a new one', () => {
  assert.notEqual(back(film, at('/')).current?.id, home.current?.id)
})

await test('Back past the page kept draws the one she comes to', () => {
  const other = back(filmAlone, at('/voce'))
  assert.notEqual(other.current?.id, home.current?.id)
})

await test('only the last page is kept', () => {
  const next = go(filmAlone, at('/filme/tt2'))
  assert.equal(next.kept, filmAlone.current)
})

await test('a page after a return has a number no other page has', () => {
  const again = back(filmAlone, at('/'))
  const next = go(again, at('/voce'))
  assert.notEqual(next.current?.id, filmAlone.current?.id)
  assert.notEqual(next.current?.id, home.current?.id)
})

await test('a page on its way leaves the kept one there, and whoever left takes it', () => {
  assert.equal(go(filmAlone, at(undefined)).kept, home.current)
  assert.equal(go(filmAlone, at(undefined), { nobody: true }).kept, undefined)
})

await test('Back over a slow page still finds the kept one when it comes', () => {
  const waits = back(filmAlone, at(undefined))
  assert.equal(go(waits, at('/')).current?.id, home.current?.id)
})

await test('a Back counts once: later the menu draws a new page (#4877)', () => {
  // Back to Início, then to the same Explorar as before, and Início by the menu.
  const explore = at('/explorar')
  const first = gone(go(home, explore), home.current!.id)
  const start = gone(back(first, at('/')), first.current!.id)
  const again = gone(go(start, explore), start.current!.id)
  assert.equal(again.kept?.page?.path, '/')
  assert.notEqual(go(again, at('/')).current?.id, again.kept?.id)
})

await test('a Back that a page on its way gave up is forgotten', () => {
  const given = go(back(filmAlone, at(undefined)), filmAlone.current!.page!)
  assert.notEqual(go(given, at('/')).current?.id, home.current?.id)
})

/** Ana on a film, with her Início kept. */
const ana = gone(
  go(go(NO_VISITS, at('/'), { whose: 'ana' }), at('/filme/tt1')),
  1,
)

for (const path of ['/', '/filme/tt1', undefined])
  await test(`another profile takes every page of the last one, even with no wait between them: ${path ?? 'on its way'} (#3671)`, () => {
    assert.equal(ana.kept?.page?.path, '/')
    const iara = back(ana, at(path, 'iara'), { whose: 'iara' })
    assert.equal(iara.kept, undefined)
    assert.equal(iara.leaving, undefined)
    const drawn = iara.current?.page ?? iara.current?.onItsWay
    assert.equal(drawn?.screen.name, 'iara')
    if (path) {
      assert.notEqual(iara.current?.id, ana.current?.id)
      assert.notEqual(iara.current?.id, ana.kept?.id)
    } else assert.equal(iara.current?.page, undefined)
  })

await test('a page still dissolving goes with whoever left', () => {
  const leaving = go(ana, at('/voce'))
  assert.ok(leaving.leaving)
  assert.equal(go(leaving, at('/'), { whose: 'iara' }).leaving, undefined)
})

await test('the picker leaves nothing of hers for Back', () => {
  const picker = go(ana, at('/perfis'), { whose: undefined })
  const again = back(picker, at('/'), { whose: 'ana' })
  assert.equal(picker.kept, undefined)
  assert.notEqual(again.current?.id, ana.kept?.id)
})
