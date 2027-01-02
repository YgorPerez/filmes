import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { subtitleTrack, unnamedTrack } from './playback-lifecycle.ts'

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
