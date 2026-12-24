import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { blocksInView } from './blocks.ts'
import { diaryBlocks, readDiary } from './diary-blocks.ts'
import type { HistoryView } from './social-views.ts'

const entry = (id: number, day: string | null) => ({ id: String(id), day })

await test('a month is cut in blocks, and only its first says its name (#2983)', () => {
  const november = Array.from({ length: 7 }, (_, at) => entry(at, '2026-11-20'))
  const blocks = diaryBlocks(
    [...november, entry(7, '2026-10-02'), entry(8, null)],
    6,
  )
  assert.deepEqual(
    blocks.map(({ key, title, items }) => [key, title, items.length]),
    [
      ['2026-11/0', 'Novembro de 2026', 6],
      ['2026-11/1', undefined, 1],
      ['2026-10/0', 'Outubro de 2026', 1],
      ['/0', 'Sem data', 1],
    ],
  )
})

await test('only the blocks that reach the screen, or the room around it, are drawn', () => {
  const heights = [100, 200, 200, 100, 300]
  assert.deepEqual(blocksInView(heights, 0, 100), [0, 0])
  assert.deepEqual(blocksInView(heights, 150, 450), [1, 2])
  assert.deepEqual(blocksInView(heights, 550, 5000), [3, 4])
  // Above the first and past the last: the nearest one.
  assert.deepEqual(blocksInView(heights, -900, -400), [0, 0])
  assert.deepEqual(blocksInView(heights, 2000, 3000), [4, 4])
})

await test('after a change she still has as much of the Diário as she had read', async () => {
  const asked: (string | null | undefined)[] = []
  const page = (from: number, next: string | null) =>
    ({
      items: [entry(from, null), entry(from + 1, null)],
      next,
      series: from ? undefined : [],
    }) as unknown as HistoryView
  const read = async (before?: string | null) => {
    asked.push(before)
    return before
      ? page(Number(before), before === '4' ? null : '4')
      : page(0, '2')
  }
  const again = await readDiary(read, 3)
  assert.deepEqual(asked, [null, '2'])
  assert.deepEqual(
    again.items.map((item) => item.id),
    ['0', '1', '2', '3'],
  )
  assert.deepEqual([again.next, again.series], ['4', []])
})
