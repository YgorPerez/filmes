import assert from 'node:assert/strict'
import { test } from 'node:test'
import { errorFacts, failedRequest } from './error-facts.ts'

const thrown = (name: string, message: string) =>
  Object.assign(new Error(message), {
    name,
    stack: `${name}: ${message}\n    at play (https://finder.example/assets/viewing-AbC_12-x.js:3:4567)\n    at https://finder.example/assets/startup-Zz.js:1:20?x`,
  })

const SAID: [name: string, message: string, code: string, reason?: string][] = [
  [
    'TypeError',
    "Cannot read properties of undefined (reading 'Bruno')",
    'type_error',
    'empty_value',
  ],
  [
    'TypeError',
    "null is not an object (evaluating 'a.b')",
    'type_error',
    'empty_value',
  ],
  ['TypeError', 'x.play is not a function', 'type_error', 'not_a_function'],
  ['TypeError', 'Failed to fetch', 'network_error'],
  ['TypeError', 'Load failed', 'network_error'],
  [
    'TypeError',
    'Failed to fetch dynamically imported module: https://finder.example/assets/a.js',
    'chunk_missing',
  ],
  [
    'ReferenceError',
    "Can't find variable: x",
    'reference_error',
    'not_defined',
  ],
  ['NotAllowedError', 'play() can only be…', 'not_allowed_error'],
  ['Error', 'Minified React error #418; visit https://…', 'react_418'],
  ['Error', 'bruno@example.org não pode ver Maré Baixa', 'error'],
  ['Bruno Lima', 'x', 'error'],
]

void test('an error says its kind, a known reason and the built lines, and never its message', () => {
  for (const [name, message, code, reason] of SAID)
    assert.deepEqual(errorFacts(thrown(name, message)), {
      code,
      reason,
      request: undefined,
      stack: ['viewing-AbC_12-x.js:3:4567', 'startup-Zz.js:1:20'],
    })
})

void test('a line written in the message is not one of the stack', () => {
  const { stack } = errorFacts(thrown('Error', 'joao-silva.js:1:2'))
  assert.deepEqual(stack, ['viewing-AbC_12-x.js:3:4567', 'startup-Zz.js:1:20'])
})

void test('what the server failed says its request', () => {
  const request = '0f52f556-d2d4-4609-8e2f-dd56d2d4d609'
  const { code, request: said } = errorFacts(new Error(failedRequest(request)))
  assert.deepEqual([code, said], ['server_error', request])
})

void test('what is no error is one all the same', () => {
  for (const none of [undefined, null, 'text', 3, {}])
    assert.deepEqual(errorFacts(none), {
      code: 'error',
      reason: undefined,
      request: undefined,
      stack: [],
    })
})

void test('a wrapped error is where the first one was, by the name of the one that wraps it', () => {
  const first = new Error('no such table: films')
  first.stack = 'Error: no such table: films\n    at shelf (/app/shelf.mjs:4:9)'
  const wrapped = new TypeError(first.message, { cause: first })
  wrapped.stack = 'TypeError: x\n    at fail (/app/sqlite.mjs:1:1)'
  assert.partialDeepStrictEqual(errorFacts(wrapped), {
    code: 'type_error',
    reason: 'database_schema',
    stack: ['shelf.mjs:4:9'],
  })
  const plain = Object.assign(new Error('x', { cause: 'nothing' }), {
    stack: 'Error: x\n    at fail (/app/sqlite.mjs:1:1)',
  })
  assert.deepEqual(errorFacts(plain).stack, ['sqlite.mjs:1:1'])
})
