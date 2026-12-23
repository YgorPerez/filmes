import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import {
  catalogLayout,
  pageRoom,
  heroBox,
  insideBars,
  NO_INSETS,
  pagePadding,
  pageWidth,
  sameSize,
  shelfCardWidth,
  viewportSize,
} from './viewport.ts'

const portrait = { width: 411, height: 891 }
const landscape = { width: 891, height: 411 }

void test('after the landscape player closes, the page follows the measured portrait root', () => {
  // The window still reports landscape; the root view is laid out in portrait.
  const stale = { ...landscape, scale: 2.625, fontScale: 1 }
  const size = viewportSize(stale, portrait)
  assert.deepEqual(size, { ...portrait, scale: 2.625, fontScale: 1 })
  const page = catalogLayout(size.width, false)
  assert.equal(page.columns, 2)
  assert.equal(page.cardWidth, 183)
  assert.equal(Math.round(page.posterWidth), 115)
  assert.equal(page.narrowPadding(560), 16)
})

void test('rotating portrait, landscape and back gives the same portrait layout', () => {
  const before = catalogLayout(viewportSize(portrait, portrait).width, false)
  const turned = catalogLayout(viewportSize(portrait, landscape).width, false)
  const after = catalogLayout(viewportSize(landscape, portrait).width, false)
  assert.equal(turned.columns, 4)
  assert.deepEqual(
    { ...after, narrowPadding: after.narrowPadding(560) },
    { ...before, narrowPadding: before.narrowPadding(560) },
  )
})

void test('before the root is measured, the window size stands', () => {
  assert.deepEqual(viewportSize(portrait, null), portrait)
  assert.deepEqual(viewportSize(portrait, { width: 0, height: 0 }), portrait)
})

void test('the TV keeps five columns and its wider gutter', () => {
  const tv = catalogLayout(1280, true)
  assert.equal(tv.columns, 5)
  assert.equal(tv.gutter, 48)
  assert.equal(tv.narrowPadding(680), 300)
})

void test('every page of the phone has one margin and ends one section gap above the tabs', () => {
  for (const layout of ['compact', 'film', 'wide'] as const) {
    const room = pageRoom(412, false, layout)
    assert.equal(room.paddingHorizontal, 16)
    assert.equal(room.paddingBottom, 32)
  }
  assert.equal(pageRoom(960, true, 'wide').paddingHorizontal, 48)
})

void test('a TV page beside the rail lays out in the width it has', () => {
  const page = catalogLayout(pageWidth(960, true), true)
  assert.equal(page.columns, 4)
  // Four cards and their gaps fill the column, and a form is wider than 440.
  assert.equal(4 * page.cardWidth + 3 * 12, 720 - 2 * page.gutter)
  assert.equal(720 - 2 * page.narrowPadding(680), 624)
  assert.equal(catalogLayout(pageWidth(960, false), true).columns, 5)
})

void test('a repeated layout of the same size is not a change', () => {
  assert.equal(sameSize(null, portrait), false)
  assert.equal(sameSize(portrait, { ...portrait }), true)
  assert.equal(sameSize(portrait, landscape), false)
})

void test('a shelf card is as wide as the web shelf draws it', () => {
  assert.equal(shelfCardWidth(412, false), 116)
  assert.equal(shelfCardWidth(599, false), 116)
  assert.equal(shelfCardWidth(600, false), 144)
  assert.equal(shelfCardWidth(960, true), 120)
  assert.equal(shelfCardWidth(1920, true), 180)
})

void test('a page keeps clear of the system bars and the tab bar paints under the gesture bar (#2885)', () => {
  const bars = { top: 40, right: 0, bottom: 24, left: 0 }
  assert.deepEqual(insideBars({ ...portrait, scale: 2 }, bars), {
    width: 411,
    height: 827,
    scale: 2,
  })
  const page = { paddingTop: 40, paddingRight: 0, paddingLeft: 0 }
  assert.deepEqual(pagePadding(bars, false), { ...page, paddingBottom: 24 })
  assert.deepEqual(pagePadding(bars, true), { ...page, paddingBottom: 0 })
  // The TV and an older Android have none: nothing moves.
  assert.deepEqual(insideBars(landscape, NO_INSETS), landscape)
  assert.deepEqual(pagePadding(NO_INSETS, false), {
    paddingTop: 0,
    paddingRight: 0,
    paddingBottom: 0,
    paddingLeft: 0,
  })
})

await test("Início's hero is a whole poster on a phone, and never runs under the tab bar", () => {
  assert.deepEqual(heroBox({ width: 412, height: 851 }, false), {
    wide: false,
    height: 570,
  })
  // A short phone crops the poster instead.
  assert.equal(heroBox({ width: 360, height: 616 }, false).height, 446)
  assert.deepEqual(heroBox({ width: 844, height: 390 }, false), {
    wide: true,
    height: 320,
  })
  assert.deepEqual(heroBox({ width: 960, height: 540 }, true), {
    wide: true,
    height: 270,
  })
})
