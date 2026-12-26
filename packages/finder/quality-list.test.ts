import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import type { SourceDetail } from './source-details.ts'
import {
  fallbackTiers,
  openingQualities,
  qualityHas,
  qualityLines,
  qualityNotice,
  type QualityLine,
  type Asked,
  type Qualities,
} from './quality-list.ts'

// The examples the Android port reads too (#3653): one list for both players.
const golden = JSON.parse(
  readFileSync(new URL('./quality-list-golden.json', import.meta.url), 'utf8'),
) as {
  opening: { name: string; ceiling: number; lines: QualityLine[] }[]
  lists: (Qualities & { name: string; lines: QualityLine[] })[]
  orders: (Asked & {
    name: string
    details: SourceDetail[]
    tiers: number[][]
  })[]
  fallbacks: {
    name: string
    picked?: number
    playing?: number
    has: 'hers' | 'other' | 'none'
    notice?: string
  }[]
}

/** Without the keys that hold nothing, as the table is written. */
const plain = (value: object) => JSON.parse(JSON.stringify(value)) as object

for (const { name, ceiling, lines } of golden.opening)
  void test('Qualidade while the title opens: ' + name, () => {
    assert.deepEqual(plain(openingQualities(ceiling)), lines)
  })

for (const { name, lines, ...asked } of golden.lists)
  void test('Qualidade: ' + name, () => {
    assert.deepEqual(plain(qualityLines(asked)), lines)
  })

// The Android port does not have these yet (#3778): its ticket is #3844, and
// they move to the table with it.
void test('what a play tries after another: files that name no language come after the ones in hers of their height, and before lower ones (#3778)', () => {
  const details = [
    { next: 1, resolution: 1080, audio: ['de'] },
    { next: 2, resolution: 2160, audio: [] },
    { next: 3, resolution: 2160, audio: ['en'] },
    { next: 4, resolution: 1080 },
    { next: 5, resolution: 2160, audio: ['de'] },
    { next: 6, resolution: 720, audio: ['de'] },
  ]
  const order = (asked: Asked) =>
    fallbackTiers(details, asked).map((tier) => tier.map((d) => d.next))
  const kept = { picked: 2160, languages: ['original'], original: ['de'] }
  assert.deepEqual(order(kept), [[5], [2], [1], [4], [6], [3]])
  assert.deepEqual(order({ ...kept, anyAudio: true }), [
    [5],
    [2],
    [3],
    [1],
    [4],
    [6],
  ])
})

void test('the notice of another quality: one that a source without a language has is not only in another language (#3778)', () => {
  const asked = { picked: 2160, languages: ['de'] }
  const has = (...audio: (string[] | undefined)[]) =>
    qualityHas(
      audio.map((spoken, next) => ({ next, resolution: 2160, audio: spoken })),
      asked,
    )
  assert.equal(has(['en'], []), 'hers')
  assert.equal(has(['en'], undefined), 'hers')
  assert.equal(has(['en'], ['fr']), 'other')
  assert.equal(has(['en'], ['de']), 'hers')
  assert.equal(has(), 'none')
  assert.equal(
    qualityHas([{ next: 1, resolution: 2160, audio: ['en'] }], {
      ...asked,
      languages: [],
    }),
    'hers',
  )
})

void test('Qualidade: a quality is not only in another language while one of its sources names none, though a late addon numbered it last', () => {
  const lines = qualityLines({
    details: [
      { next: 1, resolution: 2160, size: 4 * 1024 ** 3, audio: ['en'] },
      { next: 2, resolution: 1080, audio: ['en'] },
      { next: 3, resolution: 2160, size: 5 * 1024 ** 3, audio: [] },
      { next: 4, resolution: 2160, size: 6 * 1024 ** 3 },
    ],
    ceiling: 2160,
    languages: ['original'],
    original: ['de'],
  })
  assert.deepEqual(plain(lines.slice(1)), [
    { quality: 2160, label: '4K', size: '5 GB' },
    { quality: 1080, label: '1080p', note: 'só em inglês' },
  ])
})

for (const { name, picked, playing, has, notice } of golden.fallbacks)
  void test('the notice of another quality: ' + name, () => {
    assert.equal(qualityNotice(picked, playing, has), notice)
  })

for (const { name, details, tiers, ...asked } of golden.orders)
  void test('what a play tries after another: ' + name, () => {
    assert.deepEqual(
      fallbackTiers(details, asked).map((tier) => tier.map((d) => d.next)),
      tiers,
    )
  })
