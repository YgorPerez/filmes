import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import {
  catalogLayout,
  keptOffset,
  posterGrid,
  pageRoom,
  heroBox,
  openCard,
  insideBars,
  NO_INSETS,
  pagePadding,
  pageWidth,
  sameSize,
  searchGrid,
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

void test('a TV page beside the closed menu keeps five columns, and a form its reading width (#3552)', () => {
  const page = catalogLayout(pageWidth(960, true), true)
  assert.equal(page.columns, 5)
  // Five cards and their gaps fill what the menu's 95 and the margins leave.
  assert.equal(page.cardWidth, 144)
  assert.equal(865 - 2 * page.narrowPadding(680), 680)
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
  assert.equal(shelfCardWidth(960, true), 160)
  assert.equal(shelfCardWidth(1920, true), 240)
})

void test("the TV's open card is 16:9 and as tall as the posters beside it (#3955)", () => {
  assert.deepEqual(openCard(160, 1), {
    width: 427,
    height: 240,
    factLines: 1,
    words: 94,
  })
  // A larger font wraps the facts, and the room under the card has both lines.
  assert.deepEqual(openCard(160, 1.5), {
    width: 427,
    height: 240,
    factLines: 2,
    words: 171,
  })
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
  assert.deepEqual(heroBox({ width: 412, height: 851 }), {
    wide: false,
    height: 570,
  })
  // A short phone crops the poster instead.
  assert.equal(heroBox({ width: 360, height: 616 }).height, 446)
  assert.deepEqual(heroBox({ width: 844, height: 390 }), {
    wide: true,
    height: 320,
  })
})

await test("Explorar's grid starts at three posters a line on a phone, with two and four to choose", () => {
  const grid = posterGrid(412, false, 'medium')
  assert.equal(grid.columns, 3)
  assert.equal(grid.cardWidth, 118)
  assert.equal(grid.posters, false)
  assert.equal(posterGrid(412, false, 'large').columns, 2)
  // Four leave a title no room.
  const small = posterGrid(360, false, 'small')
  assert.equal(small.columns, 4)
  assert.equal(small.posters, true)
})

await test('a chosen size means the columns that fit the screen', () => {
  const columns = (width: number, television: boolean) =>
    (['large', 'medium', 'small'] as const).map(
      (size) => posterGrid(width, television, size).columns,
    )
  assert.deepEqual(columns(844, false), [3, 4, 5])
  assert.deepEqual(columns(720, true), [3, 4, 5])
  assert.deepEqual(columns(960, true), [4, 5, 6])
  // Explorar, beside the closed menu (#3552).
  assert.deepEqual(columns(pageWidth(960, true), true), [4, 5, 6])
  assert.equal(posterGrid(720, true, 'small').posters, false)
})

await test('another number of posters a line keeps the first one she saw', () => {
  const three = { columns: 3, line: 200 }
  const four = { columns: 4, line: 100 }
  // The eighth line of three starts at the 25th poster: the sixth of four.
  assert.equal(keptOffset(300 + 8 * 200, 300, three, four), 300 + 6 * 100)
  assert.equal(keptOffset(300 + 8 * 200 + 100, 300, three, four), 950)
  assert.equal(keptOffset(120, 300, three, four), 120)
})

void test("the TV's Buscar stands four posters a line beside its keys, two lines of them whole on the screen", () => {
  const { columns, cardWidth, keyboard } = searchGrid(pageWidth(960, true))
  assert.equal(columns, 4)
  // The page's margins, 20 a side, and the 20 between the keys and the posters.
  const room = 865 - 40 - keyboard - 20
  assert.ok(columns * cardWidth <= room)
  assert.ok(room - columns * cardWidth < 20)
  // A poster is 2:3 in a ring of 6 a side. The line over them takes 32 of
  // what the margins leave of the 540.
  const line = (cardWidth - 12) * 1.5 + 12
  assert.ok(2 * line + 4 <= 540 - 48 - 32)
})
