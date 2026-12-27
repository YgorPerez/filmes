import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { PREFERRED_AUDIO } from './settings.ts'
import { titleVoices } from './title-voices.ts'

const profile = {
  audioLanguages: ['original', 'en'],
  preferredAudioLanguage: 'original',
  fallbackAudioLanguage: 'en',
}
const linesOf = (
  original: readonly string[],
  asked = 'original',
  lists = profile,
) => {
  const { value, choices } = titleVoices(original, asked, lists)
  return { value, labels: choices.map(([, label]) => label) }
}

void test('a title made in one language has one line for it and for the original', () => {
  const { value, labels } = linesOf(['de'], 'de')
  assert.equal(labels[0], 'Alemão (original)')
  assert.ok(!labels.includes('Alemão'))
  assert.equal(labels.length, PREFERRED_AUDIO.length - 1)
  // Who asked for German itself sees that line checked.
  assert.equal(value, 'original')
  assert.equal(linesOf(['de'], 'en').value, 'en')
})

void test('Portuguese is one language, whatever its country', () => {
  const { value, labels } = linesOf(['pt'], 'pt-BR')
  assert.equal(labels[0], 'Português (original)')
  assert.ok(!labels.includes('Português (Brasil)'))
  assert.equal(value, 'original')
})

void test('a title made in several names them all, and each keeps its line', () => {
  const { value, labels } = linesOf(['de', 'en', 'fr'], 'de')
  assert.deepEqual(labels, [
    'Áudio original (alemão, inglês e francês)',
    ...PREFERRED_AUDIO.slice(1).map(([, label]) => label),
  ])
  assert.equal(value, 'de')
})

void test('an original nobody asks for by name is still named', () => {
  const { labels } = linesOf(['sv'])
  assert.equal(labels[0], 'Sueco (original)')
  assert.equal(labels.length, PREFERRED_AUDIO.length)
})

void test('with an unknown original the lines are the profile’s', () => {
  for (const original of [[], ['']])
    assert.deepEqual(titleVoices(original, 'de', profile), {
      value: 'de',
      choices: PREFERRED_AUDIO,
    })
})

void test('Só estes leaves her languages and the one in use', () => {
  const only = { ...profile, onlyAudioLanguages: true }
  assert.deepEqual(linesOf(['de'], 'original', only).labels, [
    'Alemão (original)',
    'Inglês',
  ])
  assert.deepEqual(linesOf(['de'], 'fr', only).labels, [
    'Alemão (original)',
    'Inglês',
    'Francês',
  ])
  const dubbed = { ...only, audioLanguages: ['pt-BR'] }
  assert.deepEqual(linesOf(['de'], 'pt-BR', dubbed).labels, [
    'Português (Brasil)',
  ])
  // A title made in her language is hers without Original in the list.
  assert.deepEqual(linesOf(['pt'], 'pt-BR', dubbed).labels, [
    'Português (original)',
  ])
})
