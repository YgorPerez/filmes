import assert from 'node:assert/strict'
import { test } from 'node:test'
import { inSettings, SETTINGS_ROWS, YOU_ROWS } from './you-words.ts'

void test('Você has the rows the Owner put in order (#3671)', () => {
  assert.deepEqual(
    YOU_ROWS.map(({ label }) => label),
    [
      'Editar perfil',
      'Diário',
      'Listas',
      'Downloads',
      'Estatísticas',
      'Meu gosto',
      'Casa',
      'Ler QR',
      'Ajustes',
      'Seu Perfil',
      'Sobre o Finder',
      'Relatar problema',
    ],
  )
})

void test('Editar perfil is of Você, where coming back from it lands (#3686)', () => {
  assert.equal(inSettings('profile'), false)
  assert.equal(inSettings('playback'), true)
  assert.ok(!SETTINGS_ROWS.some(({ label }) => /perfil/i.test(label)))
})
