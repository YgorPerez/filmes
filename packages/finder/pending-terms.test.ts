import assert from 'node:assert/strict'
import { test } from 'node:test'
import { termsToAsk } from './pending-terms.ts'

const terms = (...pending: string[]) => ({
  version: 1,
  title: 'Termos de reprodução',
  text: ['…'],
  pending,
})

void test('what she accepted on her phone is not asked again on the TV', async () => {
  const known = terms('iara', 'bruno')
  assert.deepEqual(
    await termsToAsk(known, ['iara'], () => Promise.resolve(terms('bruno'))),
    terms('bruno'),
  )
  assert.equal(
    await termsToAsk(known, ['iara'], () => Promise.resolve(undefined)),
    undefined,
  )
})

void test('it reads again only for who is still to accept, and keeps what it knows with no answer', async () => {
  const known = terms('bruno')
  const never = () => assert.fail('It read the terms again')
  assert.equal(await termsToAsk(known, ['iara'], never), known)
  assert.equal(await termsToAsk(undefined, ['iara'], never), undefined)
  assert.equal(
    await termsToAsk(known, ['bruno'], () =>
      Promise.reject(new Error('Offline')),
    ),
    known,
  )
})
