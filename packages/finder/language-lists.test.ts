import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  acceptsAudio,
  acceptsSubtitle,
  audioList,
  audioOrder,
  spokenAudio,
} from './language-lists.ts'

type Example = { name: string; list?: string[]; only: boolean }
// The examples the Android app follows too (LanguageListsTest.kt).
const golden = JSON.parse(
  readFileSync(
    new URL('./language-lists-golden.json', import.meta.url),
    'utf8',
  ),
) as {
  audio: (Example & {
    pair?: [string, string]
    original: string[]
    order: string[]
    /** The languages of a file, by commas. */
    files: Record<string, boolean>
  })[]
  guessed: {
    name: string
    audio: string[]
    assumed: boolean
    original: string[]
    spoken: string[]
  }[]
  subtitles: (Example & { list: string[]; tracks: Record<string, boolean> })[]
}

for (const { name, list, pair, only, original, order, files } of golden.audio)
  void test('audio: ' + name, () => {
    const [first, next] = pair ?? ['original', 'en']
    const profile = {
      ...(list && { audioLanguages: list }),
      onlyAudioLanguages: only,
      preferredAudioLanguage: first,
      fallbackAudioLanguage: next,
    }
    assert.deepEqual(audioOrder(audioList(profile), original), order)
    for (const [audio, accepted] of Object.entries(files))
      assert.equal(
        acceptsAudio(profile, audio ? audio.split(',') : [], original),
        accepted,
        audio,
      )
  })

for (const { name, audio, assumed, original, spoken } of golden.guessed)
  void test('guessed: ' + name, () => {
    assert.deepEqual(
      spokenAudio({ audio, assumedAudio: assumed }, original) ?? [],
      spoken,
    )
  })

for (const { name, list, only, tracks } of golden.subtitles)
  void test('subtitles: ' + name, () => {
    const [subtitleLanguage = '', ...subtitleFallbacks] = list
    for (const [language, accepted] of Object.entries(tracks))
      assert.equal(
        acceptsSubtitle(
          { subtitleLanguage, subtitleFallbacks, onlySubtitleLanguages: only },
          language,
        ),
        accepted,
        language,
      )
  })
