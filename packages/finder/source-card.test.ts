import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { languageInWords, languageMark } from './language-flags.ts'
import { sourceCard, sourceGroups, type Listener } from './source-card.ts'
import type { SourceDetail } from './source-details.ts'

// The examples the Android port reads too (#3646): one card for both players.
const golden = JSON.parse(
  readFileSync(new URL('./source-card-golden.json', import.meta.url), 'utf8'),
) as {
  languages: { tag: string; code: string; flag?: string; words: string }[]
  cards: {
    name: string
    detail: SourceDetail
    listener: Listener
    notes?: string[]
    card: object
  }[]
  list: {
    playing: number
    listener: Listener
    details: SourceDetail[]
    groups: { label: string; rows: { next: number; notes: string[] }[] }[]
  }
}

/** Without the keys that hold nothing, as the table is written. */
const plain = (value: object) => JSON.parse(JSON.stringify(value)) as object

for (const { name, detail, listener, notes, card } of golden.cards)
  void test('the card of a source: ' + name, () => {
    assert.deepEqual(plain(sourceCard(detail, listener, notes)), card)
  })

void test('a language is its code, with a flag when it has one of its own', () => {
  for (const { tag, words, ...mark } of golden.languages) {
    assert.deepEqual(languageMark(tag), mark, tag)
    assert.equal(languageInWords(tag), words)
  }
})

void test('the list keeps its groups and order, and marks the best and the one playing', () => {
  const { details, playing, listener, groups } = golden.list
  assert.deepEqual(
    sourceGroups(details, playing, listener).map(({ label, rows }) => ({
      label,
      rows: rows.map(({ next, card }) => ({ next, notes: card.notes })),
    })),
    groups,
  )
})
