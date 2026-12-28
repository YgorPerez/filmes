import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  sagaCardLabel,
  sagaPlace,
  sagaStart,
  sagaTitle,
  type TitleSaga,
} from './sagas.ts'

const SAGA: TitleSaga = {
  id: 'Q1',
  name: 'Trilogia da Maré',
  films: [
    { id: 'tt1', title: 'Cais', year: 2008, seen: 8, place: 1 },
    { id: 'tt2', title: 'O Farol', year: 2012, place: 2, current: true },
    { id: 'tt3', title: 'Maré Baixa', place: 4 },
  ],
}

await test('a card says its place in the saga, its film, her mark and whether it is the page’s own', () => {
  assert.deepEqual(SAGA.films.map(sagaCardLabel), [
    '1, Cais (2008), Já vi · 4 de 5 estrelas',
    '2, O Farol (2012), este título',
    '4, Maré Baixa',
  ])
  assert.deepEqual(SAGA.films.map(sagaPlace), ['1', '2 · Este', '4'])
})

await test('the rail opens at the page’s own title, or at the first film without it', () => {
  assert.equal(sagaStart(SAGA), 1)
  assert.equal(sagaStart({ ...SAGA, films: [SAGA.films[2]!] }), 0)
})

await test('one saga is the section’s title; more share one, over their chips', () => {
  assert.equal(sagaTitle([SAGA]), 'Trilogia da Maré')
  assert.equal(sagaTitle([SAGA, { ...SAGA, id: 'Q2' }]), 'Sagas e coleções')
})
