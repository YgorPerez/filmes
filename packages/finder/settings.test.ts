import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  DEFAULT_MAX_QUALITY,
  PREFERRED_AUDIO,
  THEME_OPTIONS,
  optionLabel,
  playbackToSave,
  readMaxQuality,
  saveMaxQuality,
} from './settings.ts'

const memory = () => {
  const values = new Map<string, string>()
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  }
}

void test('each browser keeps its own maximum quality, offered values only', () => {
  const browser = memory()
  assert.equal(readMaxQuality(browser), DEFAULT_MAX_QUALITY)
  assert.equal(saveMaxQuality(browser, 720), true)
  assert.equal(readMaxQuality(browser), 720)
  assert.equal(readMaxQuality(memory()), DEFAULT_MAX_QUALITY)
  assert.equal(saveMaxQuality(browser, 999), false)
  assert.equal(readMaxQuality(browser), 720)
  browser.setItem('finder-max-quality', 'muito')
  assert.equal(readMaxQuality(browser), DEFAULT_MAX_QUALITY)
})

void test('a storage that refuses reads as the default and saves nothing', () => {
  const blocked = {
    getItem: () => {
      throw new Error('blocked')
    },
    setItem: () => {
      throw new Error('blocked')
    },
  }
  assert.equal(readMaxQuality(blocked), DEFAULT_MAX_QUALITY)
  assert.equal(saveMaxQuality(blocked, 1080), false)
  assert.equal(saveMaxQuality(undefined, 1080), false)
  const browser = memory()
  assert.equal(saveMaxQuality({ ...browser, setItem: () => {} }, 720), false)
  assert.equal(readMaxQuality(browser), DEFAULT_MAX_QUALITY)
  assert.equal(saveMaxQuality(browser, 720), true)
  assert.equal(readMaxQuality(browser), 720)
})

void test('each playback picker shows the selected value and preserves unknown values', () => {
  for (const options of [THEME_OPTIONS, PREFERRED_AUDIO]) {
    for (const [value, title] of options)
      assert.equal(optionLabel(options, value), title)
    assert.equal(optionLabel(options, 'unknown'), 'unknown')
  }
})

void test('a save leaves out the names an app from before reads, unless they are all there is', () => {
  const today = {
    audioLanguages: ['original', 'pt-BR', 'en'],
    subtitleLanguage: 'pt-BR',
    subtitleFallbacks: [],
    autoplay: true,
    autoSkip: false,
    maxResolution: 0,
    subtitlesOnlyWhenAudioDiffers: true,
    subtitleAutosync: true,
    subtitleScale: 100,
  }
  const pair = {
    preferredAudioLanguage: 'original',
    fallbackAudioLanguage: 'pt-BR',
  }
  const read = { ...today, ...pair, subtitleSize: 'medium' }
  assert.deepEqual(playbackToSave(read), today)
  const { audioLanguages: _list, ...older } = today
  assert.deepEqual(playbackToSave({ ...older, ...pair }), { ...older, ...pair })
})
