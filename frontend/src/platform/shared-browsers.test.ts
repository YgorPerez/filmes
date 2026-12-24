import { expect, test } from 'vite-plus/test'
import { makeRoom } from './shared-browsers'

const LIMITS = { each: 3, all: 5 }

/** The browsers, oldest first, as `casa` and a number; who is left once
 * another enters `household`. */
const left = (browsers: readonly string[], household: string) => {
  const sessions = new Map(
    browsers.map((id) => [id, { access: { household: id.split(' ')[0]! } }]),
  )
  makeRoom(sessions, household, LIMITS)
  return [...sessions.keys()]
}

test('a full Casa lets go of its own oldest', () => {
  expect(left(['sala 1', 'praia 1', 'praia 2', 'praia 3'], 'praia')).toEqual([
    'sala 1',
    'praia 2',
    'praia 3',
  ])
})

test('when all are full, the oldest of the Casa with the most leaves', () => {
  expect(
    left(['sala 1', 'sítio 1', 'praia 1', 'sala 2', 'sala 3'], 'sítio'),
  ).toEqual(['sítio 1', 'praia 1', 'sala 2', 'sala 3'])
  expect(
    left(['sala 1', 'praia 1', 'praia 2', 'sítio 1', 'praia 3'], 'sítio'),
  ).toEqual(['sala 1', 'praia 2', 'sítio 1', 'praia 3'])
})

test('with room, no one leaves', () => {
  expect(left(['sala 1', 'praia 1'], 'sala')).toHaveLength(2)
})
