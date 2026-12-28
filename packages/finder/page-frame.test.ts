import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import {
  backShown,
  bringOffset,
  landShown,
  pageFrame,
  showFrame,
} from './page-frame.ts'

const view = { y: 100, height: 400 }

await test('a page stays where it is while the whole focused piece shows (#2884)', () => {
  assert.equal(bringOffset(250, view, { y: 130, height: 60 }), undefined)
  assert.equal(bringOffset(250, view, { y: 410, height: 60 }), undefined)
  // At the page's own top, there is no more to show above the piece.
  assert.equal(bringOffset(0, view, { y: 100, height: 60 }), undefined)
})

await test('a card that fills its shelf stays where it was while the whole of it shows (#3327)', () => {
  assert.equal(bringOffset(250, view, { y: 120, height: 380 }, 0), undefined)
  // What Android rounds is no cut.
  assert.equal(bringOffset(250, view, { y: 120.6, height: 380 }, 0), undefined)
  assert.equal(bringOffset(250, view, { y: 140, height: 380 }, 0), 280)
})

await test('a focused piece against an edge gets room around it (#2709)', () => {
  assert.equal(bringOffset(250, view, { y: 440, height: 60 }), 420)
  assert.equal(bringOffset(250, view, { y: 100, height: 60 }), 80)
})

await test('a focused piece out of sight comes to the middle of the page', () => {
  assert.equal(bringOffset(0, view, { y: 900, height: 60 }), 630)
  assert.equal(bringOffset(900, view, { y: -100, height: 60 }), 530)
})

await test('a piece taller than the page is shown from its start (#4778)', () => {
  assert.equal(bringOffset(250, view, { y: 300, height: 500 }), 450)
})

await test('a page never scrolls above its top', () => {
  assert.equal(bringOffset(40, view, { y: 80, height: 60 }), 0)
})

await test('a page scrolls to where a part of it is kept, back from under another page too (#2942)', () => {
  const scrolls: unknown[] = []
  const at = (y: number) => ({
    measureInWindow: (
      say: (x: number, y: number, w: number, h: number) => void,
    ) => say(0, y, 0, 0),
  })
  const node = {
    getNativeScrollRef: () => at(100),
    getInnerViewRef: () => at(-600),
    scrollTo: (to: unknown) => scrolls.push(to),
  } as unknown as Parameters<ReturnType<typeof pageFrame>['attach']>[0]
  const frame = pageFrame()
  frame.attach(node)
  frame.scrolled({
    nativeEvent: { contentOffset: { x: 0, y: 700 } },
  } as Parameters<typeof frame.scrolled>[0])
  // The page under another lets go of its scroll, and takes the same back.
  frame.attach(null)
  frame.attach(node)
  frame.keep(at(-400), (offset, top) => {
    assert.deepEqual([offset, top], [700, 200])
    return 450
  })
  assert.deepEqual(scrolls, [{ y: 450, animated: false }])
})

await test('a page past the start of a part goes back up to it, and one above it stays (#2975)', () => {
  const scrolls: unknown[] = []
  const frame = pageFrame()
  frame.attach({
    scrollTo: (to: unknown) => scrolls.push(to),
  } as unknown as Parameters<typeof frame.attach>[0])
  const at = (y: number) =>
    frame.scrolled({
      nativeEvent: { contentOffset: { x: 0, y } },
    } as Parameters<typeof frame.scrolled>[0])
  at(300)
  assert.equal(frame.upTo(500), false)
  at(900)
  assert.equal(frame.upTo(500), true)
  assert.deepEqual(scrolls, [{ y: 500, animated: false }])
})

await test('the menu gives the remote back to the piece she was on, of the page she sees (#3327)', () => {
  const landed: string[] = []
  const piece = (name: string) => ({
    requestTVFocus: () => landed.push(name),
  })
  assert.equal(landShown(), false)
  const under = pageFrame()
  under.rest(piece('Assistir'))
  const over = pageFrame()
  const leave = showFrame(over)
  // Nothing on it had the focus yet.
  assert.equal(landShown(), false)
  over.rest(piece('Meu gosto'))
  over.rest(piece('Diário'))
  assert.equal(landShown(), true)
  assert.deepEqual(landed, ['Diário'])
  leave()
  assert.equal(landShown(), false)
})

await test('a page that comes back scrolled brings a piece from where it is, not from its top (#3327)', () => {
  const frame = pageFrame()
  const scrolls: unknown[] = []
  const box = (y: number, height: number) => ({
    measureInWindow: (
      back: (x: number, y: number, width: number, height: number) => void,
    ) => back(0, y, 900, height),
  })
  frame.attach(
    {
      scrollTo: (to: unknown) => scrolls.push(to),
      getNativeScrollRef: () => box(200, 300),
      getInnerViewRef: () => box(-200, 900),
    } as unknown as Parameters<typeof frame.attach>[0],
    400,
  )
  // Its foot is 20 under the page's.
  frame.bring(box(270, 250))
  assert.deepEqual(scrolls, [{ y: 445, animated: false }])
})

await test('a piece comes into view from where the page is, before any event tells it moved (#3202)', () => {
  const frame = pageFrame()
  const scrolls: unknown[] = []
  const box = (y: number, height: number) => ({
    measureInWindow: (
      back: (x: number, y: number, width: number, height: number) => void,
    ) => back(0, y, 900, height),
  })
  frame.attach({
    scrollTo: (to: unknown) => scrolls.push(to),
    getNativeScrollRef: () => box(0, 540),
    getInnerViewRef: () => box(0, 1422),
  } as unknown as Parameters<typeof frame.attach>[0])
  frame.scrolled({
    nativeEvent: { contentOffset: { x: 0, y: 593 } },
  } as Parameters<typeof frame.scrolled>[0])
  // Android took the page to its top as the field got the focus.
  frame.bring(box(818, 58))
  assert.deepEqual(scrolls, [{ y: 577, animated: false }])
})

await test('Back closes what is innermost on the page she sees, whatever drew last (#3202)', () => {
  const closed: string[] = []
  const stats = pageFrame()
  // Back from a title the page is drawn anew: the list over it tells first.
  const list = stats.closes(3, () => closed.push('list'))
  const area = stats.closes(2, () => closed.push('page'))
  assert.equal(backShown(), false)

  const leaveStats = showFrame(stats)
  assert.equal(backShown(), true)
  list()
  assert.equal(backShown(), true)
  assert.deepEqual(closed, ['list', 'page'])

  // A title over it, on the phone, keeps the page under it as it was.
  leaveStats()
  const leaveTitle = showFrame(pageFrame())
  assert.equal(backShown(), false)
  leaveTitle()

  showFrame(stats)
  area()
  assert.equal(backShown(), false)
  assert.deepEqual(closed, ['list', 'page'])
})
