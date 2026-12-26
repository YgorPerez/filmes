import assert from 'node:assert/strict'
import test from 'node:test'
import { pinRefusal, pinWaitWords, waitSeconds } from './pin-wait.ts'

void test('the wait is said in minutes or hours, rounded up, and only its own person reads how to end a long one', () => {
  const way = ' Para abrir antes, troque o PIN no site, com a sua Conta.'
  for (const [seconds, words] of [
    [1, '1 minuto.'],
    [60, '1 minuto.'],
    [61, '2 minutos.' + way],
    [900, '15 minutos.' + way],
    [3541, '1 hora.' + way],
    [3601, '2 horas.' + way],
    [21_600, '6 horas.' + way],
  ] as const) {
    const wait = 'Muitas tentativas. Tente de novo em ' + words
    assert.equal(pinWaitWords(seconds, true), wait)
    assert.equal(pinWaitWords(seconds), wait.replace(way, ''))
  }
})

void test('a wrong PIN is said as one', () => {
  const refused = Object.assign(new Error('Wrong PIN'), { code: 'pin' })
  assert.equal(pinRefusal(refused), 'Confira o PIN e tente de novo.')
})

void test('a refusal with no known wait asks to check the PIN', () => {
  const wait = (message: string) =>
    pinRefusal(Object.assign(new Error(message), { code: 'wait' }))
  assert.match(wait('300'), /em 5 minutos/)
  for (const said of [
    wait('Device request failed'),
    pinRefusal(Object.assign(new Error('300'), { code: 'offline' })),
    pinRefusal(undefined),
  ])
    assert.match(said, /^Confira o PIN\./)
})

void test('only whole seconds within a day are a wait', () => {
  assert.equal(waitSeconds('300'), 300)
  for (const wrong of ['', '0', '-5', '1.5', 'abc', '90000', undefined, null])
    assert.equal(waitSeconds(wrong), undefined)
})
