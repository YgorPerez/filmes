import assert from 'node:assert/strict'
import test from 'node:test'
import {
  episodeRanges,
  rangeAt,
  rangeLabel,
  rangeName,
  rangeText,
} from './episode-ranges.ts'

/** Episódios numbered `from` to `to`, without the ones of `missing`. */
const numbered = (from: number, to: number, missing: readonly number[] = []) =>
  Array.from({ length: to - from + 1 }, (_, i) => ({
    number: from + i,
  })).filter(({ number }) => !missing.includes(number))

await test('a Temporada of 100 Episódios or fewer has no ranges', () => {
  assert.deepEqual(episodeRanges([]), [])
  assert.deepEqual(episodeRanges(numbered(1, 100)), [])
})

await test('a longer one is cut each 100, and the last range ends at its last Episódio', () => {
  assert.deepEqual(episodeRanges(numbered(1, 101)).map(rangeText), [
    '1–100',
    '101',
  ])
  const ranges = episodeRanges(numbered(1, 1180))
  assert.equal(ranges.length, 12)
  assert.deepEqual(ranges.slice(0, 2).map(rangeText), ['1–100', '101–200'])
  assert.deepEqual(ranges.at(-1), {
    first: 1101,
    last: 1180,
    start: 1100,
    end: 1180,
  })
})

await test('a range counts by the number, not by the place, of its Episódios', () => {
  // Two the Catálogo lacks, and a Temporada that goes on counting.
  const holed = episodeRanges(numbered(1, 250, [3, 200]))
  assert.deepEqual(holed, [
    { first: 1, last: 100, start: 0, end: 99 },
    { first: 101, last: 200, start: 99, end: 198 },
    { first: 201, last: 250, start: 198, end: 248 },
  ])
  assert.deepEqual(episodeRanges(numbered(62, 206)).map(rangeText), [
    '62–100',
    '101–200',
    '201–206',
  ])
  // More than 100 in all, and one range with none of them.
  assert.deepEqual(
    episodeRanges([...numbered(1, 90), ...numbered(201, 220)]).map(rangeText),
    ['1–100', '201–220'],
  )
})

await test('it opens on the range she chose, else on the one of her Episódio, else on the first', () => {
  const ranges = episodeRanges(numbered(1, 291))
  assert.equal(rangeAt(ranges, 249)?.first, 201)
  assert.equal(rangeAt(ranges, 99)?.first, 1)
  assert.equal(rangeAt(ranges, 100)?.first, 101)
  assert.equal(rangeAt(ranges, 249, 1)?.first, 1)
  // None of hers here, and a choice of another Temporada.
  assert.equal(rangeAt(ranges, -1)?.first, 1)
  assert.equal(rangeAt(ranges, 249, 901)?.first, 201)
  assert.equal(rangeAt([], 0), undefined)
})

await test('a range is named in words, for a screen reader', () => {
  const [, second, last] = episodeRanges(numbered(1, 201))
  assert.equal(rangeName(second!), 'Episódios 101 a 200')
  assert.equal(rangeName(last!), 'Episódio 201')
  assert.equal(
    rangeLabel(second!),
    'Escolher faixa de episódios. Episódios 101 a 200',
  )
})
