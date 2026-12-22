import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  ask,
  closeQuestion,
  focusOn,
  openQuestion,
  questionOrigin,
} from './question.ts'

const spot = () => ({ requestTVFocus: () => undefined })
const question = (title: string) => ({ title, answers: [] })

void test('a question gives the focus back to where it was asked, once', () => {
  const trigger = spot()
  focusOn(trigger)
  ask(question('Excluir?'))
  focusOn(spot()) // its Cancelar
  closeQuestion()
  assert.equal(openQuestion(), undefined)
  assert.equal(questionOrigin(), trigger)
  assert.equal(questionOrigin(), null)
})

void test('a question asked from an answer goes back to the first trigger', () => {
  const trigger = spot()
  focusOn(trigger)
  ask(question('Sair?'))
  focusOn(spot())
  closeQuestion()
  ask(question('Descartar?'))
  assert.equal(openQuestion()?.title, 'Descartar?')
  closeQuestion()
  assert.equal(questionOrigin(), trigger)
})
