import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { fileReferences } from './file-lines.ts'
import {
  film,
  indexedFile,
  lines,
  subtitleTrack,
  VIDEO_TRACK,
} from './file-lines.fixture.ts'

void test('the index gives when each line of the whole film starts, from the head and the index alone', async () => {
  const text = lines(600)
  const file = indexedFile({
    tracks: [VIDEO_TRACK, subtitleTrack(2)],
    entries: { 1: lines(90, 60_000), 2: text },
    minutes: 90,
  })
  const { read, asked } = film(file)
  const { references } = await fileReferences(read)
  assert.deepEqual(references, [{ starts: text, whole: true, kind: 'text' }])
  const bytes = asked.reduce((sum, [from, to]) => sum + to - from, 0)
  assert.ok(bytes < 200_000, `${bytes} bytes of ${file.length}`)
})

void test('up to three heads after the first are followed to the index, and no more', async () => {
  const text = lines(600)
  for (const heads of [1, 3, 4]) {
    const { read } = film(
      indexedFile({
        tracks: [VIDEO_TRACK, subtitleTrack(2)],
        entries: { 2: text },
        minutes: 90,
        heads,
      }),
    )
    const found = await fileReferences(read)
    assert.deepEqual(
      found.references.map(({ starts }) => starts.length),
      heads > 3 ? [] : [600],
    )
    if (heads > 3) assert.equal(found.why, 'no index')
  }
})

void test('the best three full tracks serve: text before images, then those flagged as forced, and comments last', async () => {
  const { read } = film(
    indexedFile({
      tracks: [
        VIDEO_TRACK,
        subtitleTrack(2, { name: 'Commentary' }),
        subtitleTrack(3, { codec: 'S_HDMV/PGS' }),
        subtitleTrack(4, { forced: true }),
        subtitleTrack(5),
        // Signs only, and one that stops at half of the film.
        subtitleTrack(6),
        subtitleTrack(7),
      ],
      entries: {
        2: lines(900, 5_900),
        3: lines(1200, 4_400),
        4: lines(610, 8_700),
        5: lines(600),
        6: lines(30, 170_000),
        7: lines(600, 4_000),
      },
      minutes: 90,
    }),
  )
  const { references } = await fileReferences(read)
  assert.deepEqual(
    references.map(({ starts, kind }) => [starts.length, kind]),
    [
      [600, 'text'],
      [1200, 'images'],
      [610, 'text'],
    ],
  )
})

void test('a file with nothing to compare says why, and reads no further', async () => {
  const mp4 = film(new Uint8Array(300_000).fill(7))
  assert.equal((await fileReferences(mp4.read)).why, 'not matroska')
  assert.equal(mp4.asked.length, 1)
  const plain = film(
    indexedFile({ tracks: [VIDEO_TRACK], entries: {}, minutes: 90 }),
  )
  assert.equal((await fileReferences(plain.read)).why, 'no subtitles')
  assert.equal(plain.asked.length, 1)
  // HandBrake writes the tracks, and no entry of theirs.
  const unlisted = film(
    indexedFile({
      tracks: [VIDEO_TRACK, subtitleTrack(2)],
      entries: { 1: lines(90, 60_000) },
      minutes: 90,
    }),
  )
  assert.equal((await fileReferences(unlisted.read)).why, 'no full track')
})
