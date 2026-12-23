import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  openFirst,
  SESSION_LIST,
  sessionWhen,
  toTell,
  type SessionRow,
} from './session-list.ts'

const row = (id: string, more: Partial<SessionRow> = {}): SessionRow => ({
  id,
  date: '2026-11-20',
  when: 'Hoje',
  people: [
    { person: 'ana', name: 'Você' },
    { person: 'teo', name: 'Teo' },
  ],
  films: [
    { id: 'tt1', title: 'Cais' },
    { id: 'tt2', title: 'Fronteira' },
  ],
  state: 'open',
  ...more,
})

void test('a row says its day short, with the year only when it is another one', () => {
  const today = '2026-11-20'
  assert.equal(sessionWhen('2026-11-20', today), 'Hoje')
  assert.equal(sessionWhen('2026-11-19', today), 'Ontem')
  assert.equal(sessionWhen('2026-11-14', today), 'Sábado')
  assert.equal(sessionWhen('2026-11-13', today), '13 nov')
  assert.equal(sessionWhen('2025-11-13', today), '13 nov 2025')
  assert.equal(sessionWhen('2026-11-13', null), '13 nov 2026')
})

void test('a row names the film they saw, or who is in it while there is none', () => {
  assert.equal(SESSION_LIST.headline(row('a')), 'Você e Teo')
  assert.equal(SESSION_LIST.headline(row('b', { chosen: true })), 'Cais')
  assert.equal(
    SESSION_LIST.headline(row('c', { state: 'told', films: [] })),
    'Não viram nada',
  )
  assert.equal(SESSION_LIST.caption(row('a')), 'Hoje · Aberta')
  const waiting = row('d', {
    when: 'Ontem',
    household: 'Casa',
    state: 'to-tell',
  })
  assert.equal(
    SESSION_LIST.caption(waiting),
    'Ontem · Casa · Para\u00a0contar',
  )
  assert.equal(SESSION_LIST.caption(waiting, true), 'Ontem · Casa')
  assert.equal(SESSION_LIST.caption(row('e', { state: 'told' })), 'Hoje')
})

void test('the notice counts the ones to tell, and says nothing without one', () => {
  const rows = [
    row('told', { state: 'told', date: '2026-11-19' }),
    row('old', { state: 'to-tell', date: '2026-11-10' }),
    row('open'),
    row('older', { state: 'to-tell', date: '2026-11-01' }),
  ]
  assert.deepEqual(
    openFirst(rows).map((r) => r.id),
    ['open', 'old', 'older', 'told'],
  )
  assert.equal(
    SESSION_LIST.notice(toTell(rows).length),
    '2 Sessões para contar',
  )
  assert.equal(SESSION_LIST.notice(1), '1 Sessão para contar')
  assert.equal(SESSION_LIST.notice(0), null)
})
