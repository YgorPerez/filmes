import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { flashScroller } from './flash-scroller.ts'
import { legendScroller } from './legend-scroller.ts'
import { ownScroller } from './own-scroller.ts'
import type { Scroller } from './title-list.ts'

// The same questions to each list. What answers for a library here has its
// arithmetic, read in its source, and draws nothing: the stories prove the
// page itself.

const KEYS = ['e1', 'e2', 'e3', 'e4', 'e5']
const TALL = [100, 300, 200, 300, 250]
const top = (index: number) => TALL.slice(0, index).reduce((a, b) => a + b, 0)
/** What is over the rows, and what she sees of the page. */
const HEADER = 600
const VIEW = 400

type Page = { offset: number; rows: number }
type ToIndex = { index: number; viewOffset?: number; viewPosition?: number }

/** `useRecyclerViewController.tsx` and `RecyclerViewManager.ts`, 2.3.3. */
function flash(page: Page): Scroller {
  const layout = (index: number) =>
    index < page.rows ? { y: top(index), height: TALL[index]! } : undefined
  return flashScroller(
    () =>
      ({
        props: { data: KEYS.slice(0, page.rows) },
        getLayout: layout,
        getFirstItemOffset: () => HEADER,
        getAbsoluteLastScrollOffset: () => page.offset,
        computeVisibleIndices: () => ({
          startIndex: KEYS.findIndex(
            (_, at) => top(at) + TALL[at]! > page.offset - HEADER,
          ),
        }),
        scrollToIndex: async ({ index, viewOffset = 0 }: ToIndex) => {
          page.offset = layout(index)!.y + viewOffset + HEADER
        },
        scrollToOffset: ({ offset }: { offset: number }) => {
          page.offset = offset
        },
      }) as unknown as ReturnType<Parameters<typeof flashScroller>[0]>,
  )
}

/** `createImperativeHandle.ts` and `calculateOffsetWithOffsetPosition.ts`,
 * 3.10.0. */
function legend(page: Page): Scroller {
  return legendScroller(
    () =>
      ({
        anchorVisibleContent: ({ hold = true } = {}) => {
          assert.equal(hold, false, 'asking for the place holds the page')
          const from = page.offset - HEADER
          const index = KEYS.slice(0, page.rows).findIndex(
            (_, at) => top(at) + TALL[at]! > from && top(at) < from + VIEW,
          )
          return index < 0
            ? undefined
            : { key: KEYS[index], offset: from - top(index) }
        },
        getState: () => ({
          data: KEYS.slice(0, page.rows),
          indexByKey: (key: string) => KEYS.indexOf(key),
          positionAtIndex: top,
          sizeAtIndex: (index: number) => TALL[index],
        }),
        scrollToIndex: async ({
          index,
          viewOffset = 0,
          viewPosition = index === page.rows - 1 ? 1 : 0,
        }: ToIndex) => {
          page.offset =
            top(index) -
            viewOffset +
            HEADER -
            viewPosition * (VIEW - TALL[index]!)
        },
        scrollToOffset: async ({ offset }: { offset: number }) => {
          page.offset = offset
        },
      }) as unknown as ReturnType<Parameters<typeof legendScroller>[0]>,
  )
}

/** Our own (#3473), as `block-list.tsx` says where its rows stand. */
const own = (page: Page): Scroller =>
  ownScroller(
    () => ({
      top: HEADER,
      offset: page.offset,
      heights: TALL.slice(0, page.rows),
    }),
    (offset) => {
      page.offset = offset
    },
  )

/** The tabs that cover the page's top. */
const BAR = 50

for (const [name, open] of Object.entries({ flash, legend, own })) {
  const on = (offset: number, rows = KEYS.length) => {
    const page = { offset, rows }
    return { page, list: open(page) }
  }

  await test(`${name}: her place is the row under the tabs, and how much of it is above them`, () => {
    const place = (offset: number) => on(offset).list.place(BAR)
    // The page's start, with the first row's top right under the tabs.
    assert.deepEqual(place(HEADER - BAR), { index: 0, part: 0 })
    assert.deepEqual(place(HEADER + 100 - BAR + 150), { index: 1, part: 0.5 })
    // The first in the list's own view is behind the tabs.
    assert.deepEqual(place(HEADER + 400 - 30), { index: 2, part: 0.1 })
  })

  await test(`${name}: a row goes under the tabs, clear of them, the last one too`, () => {
    for (const index of [1, 3, 4]) {
      const { page, list } = on(0)
      list.to({ index, part: 0 }, BAR)
      assert.equal(page.offset, HEADER + top(index) - BAR)
    }
  })

  await test(`${name}: she comes back to the place she left`, () => {
    const offset = HEADER + 735
    const { page, list } = on(offset)
    const place = list.place(BAR)!
    page.offset = 0
    list.to(place, BAR)
    assert.equal(Math.round(page.offset), offset)
  })

  await test(`${name}: it scrolls to an offset of the page, and with no rows there is no place`, () => {
    const { page, list } = on(0, 0)
    list.toOffset(321)
    assert.equal(page.offset, 321)
    assert.equal(list.place(BAR), undefined)
  })
}
