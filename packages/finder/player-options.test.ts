import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { PLAYER_BAR_ACTIONS, PLAYER_OPTION_ROWS } from './player-options.ts'

void test('Android reads the same order and labels as the web', () => {
  const golden = JSON.parse(
    readFileSync(
      new URL('player-options-golden.json', import.meta.url),
      'utf8',
    ),
  ) as unknown
  assert.deepEqual(golden, {
    rows: PLAYER_OPTION_ROWS.map(({ key, label }) => ({ key, label })),
    bar: [...PLAYER_BAR_ACTIONS],
  })
})

void test('Velocidade is right below Fonte and the rarely used rows come after', () => {
  const labels = PLAYER_OPTION_ROWS.map((row) => row.label)
  assert.equal(labels.indexOf('Velocidade'), labels.indexOf('Fonte') + 1)
  assert.ok(labels.indexOf('Janela flutuante') > labels.indexOf('Qualidade'))
  assert.ok(labels.indexOf('Transmitir') > labels.indexOf('Qualidade'))
  assert.equal(labels.at(-1), 'Você › Reprodução')
  assert.ok(!PLAYER_BAR_ACTIONS.includes('Velocidade' as never))
})
