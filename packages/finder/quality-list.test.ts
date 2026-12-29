import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import type { SourceDetail } from './source-details.ts'
import {
  fallbackTiers,
  lineNote,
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
  notes: { name: string; line: QualityLine; note?: string }[]
  orders: (Asked & {
    name: string
    details: SourceDetail[]
    tiers: number[][]
  })[]
  has: (Asked & {
    name: string
    details: SourceDetail[]
    has: 'hers' | 'other' | 'none'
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

for (const { name, line, note } of golden.notes)
  void test('what the row of a quality says: ' + name, () => {
    assert.equal(lineNote(line), note)
  })

for (const { name, details, has, ...asked } of golden.has)
  void test('whether the title has the quality she picked: ' + name, () => {
    assert.equal(qualityHas(details, asked), has)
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
