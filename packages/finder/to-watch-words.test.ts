import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  afterSheet,
  situationChoices,
  toWatchFiltered,
  toWatchSorts,
  withoutFilters,
} from './to-watch-words.ts'

const NOTHING = { seen: false, watchlist: 'filmes', removed: false }

void test('one situation is on, and another keeps the kinds and the order', () => {
  const choices = situationChoices({
    situacao: 'comecados',
    tipo: 'serie',
    ordem: 'curtos',
  })
  assert.deepEqual(
    choices.map(({ label, on }) => [label, on]),
    [
      ['Todos', false],
      ['Começados', true],
      ['Minha lista', false],
      ['Pausadas', false],
      ['Larguei', false],
    ],
  )
  assert.deepEqual(
    choices.map(({ next }) => next),
    [
      { tipo: 'serie', ordem: 'curtos' },
      { tipo: 'serie', ordem: 'curtos', situacao: 'comecados' },
      { tipo: 'serie', ordem: 'curtos', situacao: 'minha-lista' },
      { tipo: 'serie', ordem: 'curtos', situacao: 'pausadas' },
      { tipo: 'serie', ordem: 'curtos', situacao: 'larguei' },
    ],
  )
})

void test('the latest touched is the first order, and is never written', () => {
  const [recent, predicted] = toWatchSorts({ situacao: 'comecados' })
  assert.partialDeepStrictEqual(recent, {
    label: 'Mais recentes',
    on: true,
    next: { situacao: 'comecados' },
  })
  assert.partialDeepStrictEqual(predicted, {
    label: 'Nota prevista',
    on: false,
    next: { situacao: 'comecados', ordem: 'prevista' },
  })
})

void test('an order is no filter, and stays when the filters go', () => {
  assert.equal(toWatchFiltered({ ordem: 'titulo' }), false)
  assert.equal(toWatchFiltered({ 'sem-tipo': 'anime' }), true)
  assert.deepEqual(withoutFilters({ situacao: 'comecados', ordem: 'titulo' }), {
    ordem: 'titulo',
  })
})

void test('a card of her list leaves with a Já vi, or off the list', () => {
  const card = { watchlist: 'filmes' }
  assert.equal(afterSheet(card, NOTHING), 'stays')
  assert.equal(afterSheet(card, { ...NOTHING, seen: true }), 'leaves')
  assert.equal(afterSheet(card, { ...NOTHING, watchlist: null }), 'leaves')
  // Off her own list, an import's still has it.
  assert.equal(
    afterSheet(card, { ...NOTHING, watchlist: 'letterboxd' }),
    'stays',
  )
})

void test('a started card stays off the list, and out of Continuar assistindo stays on it', () => {
  const card = { started: true, watchlist: 'filmes' } as const
  const removed = { ...NOTHING, removed: true }
  assert.equal(afterSheet(card, { ...NOTHING, watchlist: null }), 'stays')
  assert.equal(afterSheet(card, removed), 'read')
  assert.equal(afterSheet(card, removed, { situacao: 'comecados' }), 'leaves')
  assert.equal(afterSheet(card, { ...removed, watchlist: null }), 'leaves')
  assert.equal(
    afterSheet({ started: true }, { seen: false, removed: true }),
    'leaves',
  )
})

void test('a série she put aside stays there, whatever she says of it', () => {
  const card = { state: 'paused', watchlist: 'filmes' } as const
  assert.equal(afterSheet(card, { ...NOTHING, seen: true }), 'stays')
  assert.equal(afterSheet(card, { ...NOTHING, watchlist: null }), 'stays')
})

void test('Pausado and Larguei take a card to a filter of their own (#4230)', () => {
  const started = { started: true, watchlist: 'filmes' } as const
  assert.equal(afterSheet(started, { ...NOTHING, state: null }), 'stays')
  assert.equal(afterSheet(started, { ...NOTHING, state: 'paused' }), 'leaves')
  const paused = { state: 'paused', watchlist: 'filmes' } as const
  assert.equal(afterSheet(paused, { ...NOTHING, state: 'paused' }), 'stays')
  assert.equal(afterSheet(paused, { ...NOTHING, state: 'left' }), 'leaves')
  assert.equal(afterSheet(paused, { ...NOTHING, state: null }), 'leaves')
})
