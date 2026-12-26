import { expect, test } from 'vite-plus/test'
import {
  afterSheet,
  situationChoices,
  toWatchFiltered,
  toWatchSorts,
  withoutFilters,
} from './to-watch-words.ts'

const NOTHING = { seen: false, watchlist: 'filmes', removed: false }

test('one situation is on, and another keeps the kinds and the order', () => {
  const choices = situationChoices({
    situacao: 'comecados',
    tipo: 'serie',
    ordem: 'curtos',
  })
  expect(choices.map(({ label, on }) => [label, on])).toEqual([
    ['Todos', false],
    ['Começados', true],
    ['Minha lista', false],
  ])
  expect(choices.map(({ next }) => next)).toEqual([
    { tipo: 'serie', ordem: 'curtos' },
    { tipo: 'serie', ordem: 'curtos', situacao: 'comecados' },
    { tipo: 'serie', ordem: 'curtos', situacao: 'minha-lista' },
  ])
})

test('the latest touched is the first order, and is never written', () => {
  const [recent, predicted] = toWatchSorts({ situacao: 'comecados' })
  expect(recent).toMatchObject({
    label: 'Mais recentes',
    on: true,
    next: { situacao: 'comecados' },
  })
  expect(predicted).toMatchObject({
    label: 'Nota prevista',
    on: false,
    next: { situacao: 'comecados', ordem: 'prevista' },
  })
})

test('an order is no filter, and stays when the filters go', () => {
  expect(toWatchFiltered({ ordem: 'titulo' })).toBe(false)
  expect(toWatchFiltered({ 'sem-tipo': 'anime' })).toBe(true)
  expect(withoutFilters({ situacao: 'comecados', ordem: 'titulo' })).toEqual({
    ordem: 'titulo',
  })
})

test('a card of her list leaves with a Já vi, or off the list', () => {
  const card = { watchlist: 'filmes' }
  expect(afterSheet(card, NOTHING)).toBe('stays')
  expect(afterSheet(card, { ...NOTHING, seen: true })).toBe('leaves')
  expect(afterSheet(card, { ...NOTHING, watchlist: null })).toBe('leaves')
  // Off her own list, an import's still has it.
  expect(afterSheet(card, { ...NOTHING, watchlist: 'letterboxd' })).toBe(
    'stays',
  )
})

test('a started card stays off the list, and out of Continuar assistindo stays on it', () => {
  const card = { started: true, watchlist: 'filmes' } as const
  const removed = { ...NOTHING, removed: true }
  expect(afterSheet(card, { ...NOTHING, watchlist: null })).toBe('stays')
  expect(afterSheet(card, removed)).toBe('read')
  expect(afterSheet(card, removed, { situacao: 'comecados' })).toBe('leaves')
  expect(afterSheet(card, { ...removed, watchlist: null })).toBe('leaves')
  expect(afterSheet({ started: true }, { seen: false, removed: true })).toBe(
    'leaves',
  )
})
