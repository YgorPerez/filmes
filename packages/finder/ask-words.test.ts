import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  ASK_FILM,
  ASK_LINES,
  ASK_ROWS,
  askRefusal,
  kindFields,
  kindOfFields,
  minutesOf,
  moreSet,
  timeOf,
} from './ask-words.ts'

void test('O que assistir? asks seven things on the screen, and the rest in five rows (#3191)', () => {
  assert.equal(ASK_FILM.title, 'O que assistir?')
  assert.deepEqual(
    ASK_LINES.map((line) => ASK_FILM.lines[line]),
    [
      'Quem vai assistir?',
      'O que vai ser?',
      'Qual o clima de hoje?',
      'Quanto tempo vocês têm?',
      'Parecido com',
      'Gênero',
      'Onde assistir',
    ],
  )
  assert.deepEqual(
    ASK_ROWS.map((row) => ASK_FILM.rows[row]),
    [
      'Limites',
      'Época, origem e prêmios',
      'Tags',
      'Ajuste fino da lista',
      'Frase ou Programa',
    ],
  )
})

void test('a refusal names the line or the row and the field it is about (#2956, #3191)', () => {
  assert.deepEqual(askRefusal('anos'), { place: 'origem', field: 'desde' })
  assert.deepEqual(askRefusal('de'), { place: 'ajuste', field: 'regra' })
  assert.deepEqual(askRefusal('frase'), { place: 'frase', field: 'pedido' })
  assert.deepEqual(askRefusal('servicos'), { place: 'onde', field: 'servico' })
  // The shortest time is a limit; the longest is on the screen.
  assert.equal(askRefusal('duracao-min')?.place, 'limites')
  assert.equal(askRefusal('duracao')?.place, 'tempo')
  // The engine's own, about no field.
  assert.equal(askRefusal('falha'), null)
})

void test('Mais ajustes says how many are set, and nothing with none (#2956)', () => {
  assert.equal(moreSet(0), null)
  assert.equal(moreSet(1), '1 ajuste')
  assert.equal(moreSet(3), '3 ajustes')
})

void test('a time is read as the chips say it, or in minutes', () => {
  assert.equal(minutesOf('1h40'), 100)
  assert.equal(minutesOf('100'), 100)
  assert.equal(minutesOf('duas horas'), null)
  assert.equal(timeOf(150), '2h30')
})

void test('an anime is asked as a Série until she says Filme, and films are the default (#3190)', () => {
  assert.deepEqual(kindOfFields(), {})
  assert.deepEqual(kindOfFields('filme', 'serie'), {})
  assert.deepEqual(kindOfFields('serie'), { kind: 'show' })
  assert.deepEqual(kindOfFields('anime'), { kind: 'show', anime: true })
  assert.deepEqual(kindOfFields('anime', 'filme'), { anime: true })
  for (const asked of [
    {},
    { kind: 'show' },
    { anime: true },
    { kind: 'show', anime: true },
  ] as const) {
    const { tipo, anime } = kindFields(asked)
    assert.deepEqual(kindOfFields(tipo, anime), asked)
  }
})
