import assert from 'node:assert/strict'
import test from 'node:test'
import { missedOf, missedWatch } from './missed-preference.ts'

const file = (next: number, resolution: number, ...audio: string[]) => ({
  next,
  resolution,
  audio,
})
const FILES = [
  file(1, 2160, 'pt-BR'),
  file(2, 1080, 'de'),
  file(3, 720, 'de', 'en'),
]

void test('a play below the quality asked for says what was listed, also in her language', () => {
  assert.deepEqual(
    missedOf(
      { height: 2160, audio: 'de' },
      { height: 1080, audio: 'de' },
      FILES,
    ),
    [
      {
        code: 'missed_quality',
        missed: {
          resolution: 2160,
          listed: 2160,
          inLanguage: 1080,
          heard: 'de',
        },
      },
    ],
  )
})

void test('a play in another language says which', () => {
  const [missed, ...rest] = missedOf(
    { height: 1080, audio: 'ja' },
    { height: 1080, audio: 'de' },
    FILES,
  )
  assert.deepEqual(rest, [])
  assert.equal(missed?.code, 'missed_audio')
  assert.partialDeepStrictEqual(missed?.missed, { inLanguage: 0, heard: 'de' })
})

void test('what is as asked, or not known, is not told', () => {
  const asked = { height: 2160, audio: 'pt-BR' }
  assert.deepEqual(missedOf(asked, { height: 2160, audio: 'pt' }, FILES), [])
  assert.deepEqual(missedOf(asked, {}, FILES), [])
})

/** One title; what was told of each file. */
function title() {
  const told: string[] = []
  let file = ''
  const watch = missedWatch(() => {
    const judged = file
    return () => told.push(judged)
  })
  return {
    told,
    end: watch.end,
    plays(name: string, from: number, to: number) {
      file = name
      for (let at = from; at <= to; at++) watch.look(name, at)
    },
  }
}

void test('only the file that stays is told, once', () => {
  const t = title()
  t.plays('1080', 0, 15)
  assert.deepEqual(t.told, [])
  t.plays('4k', 15, 200)
  t.end()
  assert.deepEqual(t.told, ['4k'])
})

void test('she who leaves early has it told, unless she hardly watched', () => {
  const early = title()
  early.plays('1080', 0, 12)
  early.end()
  assert.deepEqual(early.told, ['1080'])
  const left = title()
  left.plays('1080', 0, 5)
  left.end()
  assert.deepEqual(left.told, [])
})
