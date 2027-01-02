import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  eligibleChallenger,
  opensBeside,
  outputResolution,
  subtitleTrack,
  unnamedTrack,
} from './playback-lifecycle.ts'

const BOTH = ['pt-BR', 'en']
const pick = (languages: (string | undefined)[], promised?: string[]) => {
  const tracks = languages.map((language) => ({ language }))
  const found = unnamedTrack(tracks, 'en', promised)
  return found && tracks.indexOf(found)
}

void test('the one track that says no language is the one the source promised', () => {
  assert.equal(pick(['pt', undefined], BOTH), 1)
  assert.equal(pick(['und', 'por'], BOTH), 0)
})

void test('no track is taken for hers when it may be another', () => {
  // The source promised nothing, or others.
  assert.equal(pick(['pt', '']), undefined)
  assert.equal(pick(['pt', ''], ['pt-BR', 'es']), undefined)
  // Two say no language, one says hers, one has several, all say theirs.
  assert.equal(pick(['pt', '', 'und'], BOTH), undefined)
  assert.equal(pick(['pt', '', 'eng'], BOTH), undefined)
  assert.equal(pick(['pt', 'mul', ''], BOTH), undefined)
  assert.equal(pick(['pt', 'es'], BOTH), undefined)
})

void test('a Brazilian profile prefers the regional HLS track in either order and keeps manual choices', () => {
  const br = { language: 'pt-BR' }
  const pt = { language: 'pt-PT' }
  const generic = { language: 'por' }
  const select = (tracks: (typeof br)[], choice?: typeof br | null) =>
    subtitleTrack(
      tracks,
      choice,
      'jpn',
      {
        subtitleLanguage: 'pt-BR',
        subtitleFallbacks: [],
        subtitlesOnlyWhenAudioDiffers: true,
      },
      (track) => ({ ...track, origin: 'embedded' }),
    )
  for (const tracks of [
    [br, pt],
    [pt, br],
  ]) {
    assert.equal(select(tracks), br)
    assert.equal(select(tracks, pt), pt)
    assert.equal(select(tracks, null), undefined)
  }
  assert.equal(select([generic, br]), br)
  assert.equal(select([generic]), generic)
  assert.equal(select([pt]), pt)
  assert.equal(select([]), undefined)
})

void test('automatic alternatives follow rotation and display changes', () => {
  const examples = JSON.parse(
    readFileSync(
      new URL('./output-resolution-golden.json', import.meta.url),
      'utf8',
    ),
  ) as [number, number, number][]
  const video = { clientWidth: 0, clientHeight: 0 }
  for (const [width, height, expected] of examples) {
    video.clientWidth = width / 2
    video.clientHeight = height / 2
    const output = outputResolution(video, {
      innerWidth: 1920,
      innerHeight: 1440,
      devicePixelRatio: 2,
    })
    for (const resolution of [480, 720, 1080, 2160]) {
      assert.equal(
        eligibleChallenger({ resolution }, 2160, undefined, output),
        !expected || resolution <= expected,
      )
    }
    assert.ok(eligibleChallenger({ resolution: 2160 }, 2160, 2160, output))
    assert.ok(
      !eligibleChallenger({ resolution: 2160 }, 1080, undefined, output),
    )
  }
})

void test('a wide film fills more pixels than a letterboxed frame', () => {
  const viewport = { innerWidth: 2400, innerHeight: 1080, devicePixelRatio: 1 }
  const video = {
    clientWidth: 2400,
    clientHeight: 1080,
    videoWidth: 1920,
    videoHeight: 800,
  }
  assert.equal(outputResolution(video, viewport), 2160)
  video.videoHeight = 1080
  assert.equal(outputResolution(video, viewport), 1080)
})

void test('a file refused before, or one to download, opens beside no other', () => {
  const file = { fileId: 'a', resolution: 1080 }
  const never = () => false
  assert.equal(opensBeside(file, never), true)
  assert.equal(
    opensBeside(file, (id) => id === 'a'),
    false,
  )
  assert.equal(opensBeside({ ...file, toFetch: true }, never), false)
})
