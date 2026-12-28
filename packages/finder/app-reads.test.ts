import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isPageRead, limited } from './app-reads.ts'
import { receiveConnection } from './connection.ts'

void test('only what a page reads has the limit: never a change, a play or a Download', () => {
  for (const [action, body] of [
    ['perfis'],
    ['prateleiras', { person: 'ana' }],
    ['titulo', { person: 'ana', film: 'tt1' }],
    ['explorar', { person: 'ana', filters: {} }],
    ['para-ver', { person: 'ana', situacao: 'comecados' }],
    ['conta', { op: 'ler', path: 'perfil' }],
    ['amigos', { op: 'ler', path: 'feed', person: 'ana' }],
    ['diario', { person: 'ana' }],
    ['gosto', { person: 'ana' }],
    ['gosto', { person: 'ana', titles: {} }],
    ['administrar', { action: 'home' }],
    ['sessao-ler', { id: '1' }],
  ] as const)
    assert.equal(isPageRead(action, body), true, action)
  for (const [action, body] of [
    ['conta', { op: 'agir', path: 'editar' }],
    ['conta', { op: 'entrar' }],
    ['amigos', { op: 'agir', path: 'seguir' }],
    ['diario', { person: 'ana', entry: {} }],
    ['gosto', { person: 'ana', target: 'tt1', action: 'veto' }],
    ['gosto', { person: 'ana', favorites: [] }],
    ['administrar', { action: 'start' }],
    // The Sessão is followed every few seconds: the next question is the repeat.
    ['sessao-ler', { id: '1', revision: 'a' }],
    // A trailer she did not ask for: once, and no page waits for it (#4004).
    ['titulo', { person: 'ana', film: 'tt1', part: 'trailer' }],
    ['sessao-votar', {}],
    ['sessao', { prepare: { attendees: ['iara', 'teo'], chooser: 'iara' } }],
    ['retomar', {}],
    ['download', {}],
    ['downloads', {}],
    ['importar', {}],
    ['assistida', {}],
  ] as const)
    assert.equal(isPageRead(action, body), false, action)
})

void test('a page that failed is asked once more only with a connection, and a change never is', async () => {
  let asked = 0
  let online = true
  receiveConnection(() => online)
  const request = limited(() => {
    asked++
    return Promise.reject(Object.assign(new Error('no'), { code: 'offline' }))
  })
  await assert.rejects(request('titulo', { film: 'tt1' }))
  assert.equal(asked, 2)
  await assert.rejects(request('sessao-votar', { film: 'tt1' }))
  assert.equal(asked, 3)
  online = false
  await assert.rejects(request('titulo', { film: 'tt1' }))
  assert.equal(asked, 4)
})
