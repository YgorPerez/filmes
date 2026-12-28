import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  episodeCounts,
  detailsButtons,
  episodeCredits,
  episodeFacts,
  episodeSynopsis,
  confirmEpisodes,
  saveEpisodes,
  episodeMark,
  episodeOffer,
} from './episode-marks.ts'

void test('a passed filler counts only if explicitly marked', () => {
  const counts = episodeCounts(
    [{ episodes: [{ episode: 'a', skipFiller: true }, { episode: 'b' }] }],
    new Set(),
  )
  assert.deepEqual(
    [...counts],
    [
      ['a', 1],
      ['b', 1],
    ],
  )
})

void test('a card omits what nobody knows of its Episódio', () => {
  assert.deepEqual(episodeCredits({ guests: ['Ana', 'Eva'] }), [
    'Participações · Ana, Eva',
  ])
  assert.deepEqual(episodeCredits({}), [])
  assert.equal(episodeFacts({}), '')
  assert.equal(
    episodeFacts(
      {
        airDate: '2026-11-19',
        today: '2026-11-20',
        runtime: 45,
        imdbRating: 8.2,
      },
      'Já visto',
    ),
    'Estreou em 19 nov · 45min · IMDb 8,2 · Já visto',
  )
})

void test('what makes a translation waits for the details, and what turns it back does not (#4419)', () => {
  const press = () => undefined
  const make = { words: 'Traduzir', makes: true, busy: false, press }
  const back = { ...make, words: 'Ver original', makes: false }
  const elsewhere = { words: 'Traduzir no Google Tradutor', press }
  const said = (
    given: Partial<Parameters<typeof detailsButtons>[1]>,
  ): string[] =>
    detailsButtons('T1E2', {
      more: false,
      expanded: false,
      turn: press,
      ...given,
    }).map(({ words }) => words)
  assert.deepEqual(said({}), [])
  assert.deepEqual(said({ more: true }), ['Detalhes'])
  assert.deepEqual(said({ action: make }), ['Detalhes'])
  assert.deepEqual(said({ action: back }), ['Ver original'])
  assert.deepEqual(said({ elsewhere }), ['Detalhes'])
  assert.deepEqual(said({ expanded: true, action: make, elsewhere }), [
    'Recolher detalhes',
    'Traduzir',
    'Traduzir no Google Tradutor',
  ])
  assert.deepEqual(
    detailsButtons('T1E2', {
      more: true,
      expanded: false,
      turn: press,
      action: back,
    }).map(({ label, expanded, busy }) => [label, expanded, busy]),
    [
      ['Detalhes de T1E2', false, undefined],
      ['Ver original: T1E2', undefined, false],
    ],
  )
})

void test('a synopsis says its language, and a translation of another text is never shown (#4419)', () => {
  const english = { synopsis: 'The storm.', synopsisLanguage: 'en' as const }
  const original = {
    text: 'The storm.',
    label: 'Em inglês',
    english: true,
    whole: 'Em inglês · The storm.',
  }
  const made = { of: 'The storm.', made: 'A tempestade.' }
  assert.deepEqual(episodeSynopsis(english), original)
  assert.deepEqual(episodeSynopsis(english, made), {
    text: 'A tempestade.',
    label: 'Tradução automática',
    english: false,
    whole: 'Tradução automática · A tempestade.',
  })
  assert.deepEqual(
    episodeSynopsis(english, { ...made, original: true }),
    original,
  )
  assert.deepEqual(
    episodeSynopsis(english, { of: 'The calm.', made: 'A calmaria.' }),
    original,
  )
  // Official Portuguese that came later takes the translation's place.
  assert.deepEqual(
    episodeSynopsis({ synopsis: 'A chuva.', synopsisLanguage: 'pt' }, made),
    { text: 'A chuva.', label: undefined, english: false, whole: 'A chuva.' },
  )
})

void test('batch confirmation counts only additions across seasons', () => {
  const seasons = [
    { episodes: [{ episode: 'a' }, { episode: 'b' }] },
    { episodes: [{ episode: 'c' }] },
  ]
  const counts = episodeCounts(seasons, new Set(['a']))
  assert.deepEqual(
    [...counts],
    [
      ['b', 1],
      ['c', 2],
    ],
  )
  assert.equal(
    confirmEpisodes('Ana', counts.get('c')!),
    'Marcar 2 episódios como vistos por Ana?',
  )
})

void test('a failed write retains its request and a failed refresh retains the receipt', async () => {
  const action = { episode: 'c', requestId: 'r' }
  let writes = 0
  let reads = 0
  const write = async () => {
    if (++writes === 1) throw new Error('response lost')
    return 'added-b-c'
  }
  const refresh = async () => {
    if (++reads === 1) throw new Error('offline')
  }
  const first = await saveEpisodes(action, write, refresh)
  assert.equal(first.failed, 'write')
  assert.equal(reads, 0)
  const retry = await saveEpisodes(first.action, write, refresh)
  assert.equal(retry.failed, 'refresh')
  assert.deepEqual(retry.receipt, { token: 'added-b-c', episode: 'c' })
  await refresh()
  assert.equal(writes, 2)
  assert.equal(reads, 2)
})

void test('an episode with one action is no menu (#2977)', () => {
  const none = { more: false, mark: false, cut: false }
  assert.equal(episodeOffer(none), undefined)
  assert.equal(episodeOffer({ ...none, mark: true }), 'mark')
  assert.equal(episodeOffer({ ...none, cut: true }), 'synopsis')
  assert.equal(episodeOffer({ ...none, mark: true, cut: true }), 'menu')
  assert.equal(episodeOffer({ ...none, more: true }), 'menu')
})

void test('Vi até aqui turns into its undo and back, and says how it goes (#2918)', () => {
  const watched = ['a', 'b']
  const at = (episode: string, now = {}) =>
    episodeMark(episode, { watched, ...now })
  assert.equal(at('c'), 'mark')
  assert.equal(at('b'), undefined)
  // Marked up to b: only b takes it back.
  assert.equal(at('b', { undo: 'b' }), 'undo')
  assert.equal(at('a', { undo: 'b' }), undefined)
  // While it saves, the pressed one says so, seen by now or not.
  assert.equal(at('b', { pressed: 'b', step: 'saving' }), 'saving')
  assert.equal(at('c', { pressed: 'b', step: 'saving' }), undefined)
  // No answer: only the one she pressed tries again.
  assert.equal(at('c', { pressed: 'c', step: 'retry' }), 'retry')
  assert.equal(at('d', { pressed: 'c', step: 'retry' }), undefined)
  assert.equal(at('b', { pressed: 'b', undo: 'b', step: 'refresh' }), 'refresh')
  // Once it is over, what she pressed last says nothing.
  assert.equal(at('b', { pressed: 'b', undo: 'b' }), 'undo')
})
