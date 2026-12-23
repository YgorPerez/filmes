import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { loadingLine, loadingPhase } from './loading-screen.ts'

void test('The first seconds arriving are said in words, not as a percentage', () => {
  assert.equal(loadingLine('Procurando fonte'), 'Procurando fonte')
  assert.equal(loadingLine('Conectando'), 'Conectando')
  assert.equal(loadingLine('Carregando'), 'Preparando vídeo')
  assert.equal(loadingLine('Carregando 42%'), 'Preparando vídeo')
  assert.equal(
    loadingLine('Tentando fonte compatível · tentativa 2 · Carregando 42%'),
    'Tentando fonte compatível · tentativa 2 · Preparando vídeo',
  )
})

void test('The bar follows the search, the connection and the first seconds', () => {
  assert.equal(loadingPhase('Procurando fonte'), 0)
  assert.equal(loadingPhase('Conectando'), 1)
  assert.equal(loadingPhase('Carregando 42%'), 2)
})
