import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import {
  audioRole,
  embeddedLabel,
  type EmbeddedTrack,
} from './embedded-audio.ts'

const plain = {
  default: false,
  commentary: false,
  visuallyImpaired: false,
}

void test('a track in a named language with no other purpose is the main dialogue', () => {
  for (const language of ['de', 'deu', 'ger', 'de-DE'])
    assert.equal(audioRole({ language, disposition: plain }), 'main')
})

void test('commentary and audio description are not the main dialogue', () => {
  assert.equal(
    audioRole({ language: 'deu', disposition: { ...plain, commentary: true } }),
    'commentary',
  )
  assert.equal(
    audioRole({ language: 'ger', name: 'Kommentar des Regisseurs' }),
    'commentary',
  )
  assert.equal(
    audioRole({ language: 'en', name: "Director's commentary" }),
    'commentary',
  )
  assert.equal(
    audioRole({
      language: 'de',
      disposition: { ...plain, visuallyImpaired: true },
    }),
    'description',
  )
  assert.equal(
    audioRole({ language: 'deu', name: 'Audiodeskription' }),
    'description',
  )
  assert.equal(
    audioRole({ language: 'por', name: 'Audiodescrição' }),
    'description',
  )
})

void test('a track whose language the file does not say is unknown', () => {
  for (const language of [undefined, '', 'und', 'mul', 'zxx'])
    assert.equal(audioRole({ language }), 'unknown')
})

const track = (
  position: number,
  language: string,
  role: EmbeddedTrack['role'] = 'main',
  label?: string,
): EmbeddedTrack => ({ id: position + 10, position, language, role, label })

void test('de, deu and ger all read as German', () => {
  for (const language of ['de', 'deu', 'ger'])
    assert.equal(embeddedLabel(track(1, language)), 'Faixa 1 · Alemão')
})

void test('the label names the track and what it is for', () => {
  assert.equal(embeddedLabel(track(2, 'ger')), 'Faixa 2 · Alemão')
  assert.equal(
    embeddedLabel(track(3, 'deu', 'commentary', 'Kommentar')),
    'Faixa 3 · Alemão · Kommentar · comentário',
  )
  assert.equal(
    embeddedLabel(track(1, 'de', 'description')),
    'Faixa 1 · Alemão · audiodescrição',
  )
  assert.equal(
    embeddedLabel(track(4, 'und', 'unknown')),
    'Faixa 4 · idioma não informado',
  )
})
