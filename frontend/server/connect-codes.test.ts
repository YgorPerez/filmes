import { expect, test } from 'vite-plus/test'
import { connectCodes } from './connect-codes'

function codes() {
  let now = 0
  const kept = connectCodes(() => now)
  return { ...kept, wait: (ms: number) => (now += ms) }
}
const MINUTES = 60_000

test('a code connects one remote, which may say it again while it lasts', () => {
  const { issue, claim, wait } = codes()
  const code = issue('tv', 'casa')
  expect(code).toMatch(/^[A-HJ-NP-Z]{8}$/)
  expect(claim(code, 'casa', 'celular')).toEqual({ tv: 'tv', first: true })
  expect(claim(code, 'casa', 'outro')).toEqual({ refused: 'used' })
  // The TV shows another, and this one is still its own.
  issue('tv', 'casa')
  expect(claim(code, 'casa', 'celular')).toEqual({ tv: 'tv', first: false })
  expect(claim(code, 'casa', 'outro')).toEqual({ refused: 'used' })
  wait(5 * MINUTES)
  expect(claim(code, 'casa', 'celular')).toEqual({ refused: 'expired' })
})

test('the code a remote spent ends when the TV removes it', () => {
  const { issue, claim, forget } = codes()
  const code = issue('tv', 'casa')
  claim(code, 'casa', 'celular')
  forget('outra-tv', 'celular')
  expect(claim(code, 'casa', 'celular')).toMatchObject({ tv: 'tv' })
  forget('tv', 'celular')
  expect(claim(code, 'casa', 'celular')).toEqual({ refused: 'used' })
})

test('a code of another Casa is refused and still works in its own', () => {
  const { issue, claim } = codes()
  const code = issue('tv', 'casa')
  expect(claim(code, 'outra-casa', 'celular')).toEqual({ refused: 'household' })
  expect(claim(code, 'casa', 'celular')).toEqual({ tv: 'tv', first: true })
})

test('a code lasts five minutes, or until its TV asks for another or leaves', () => {
  const { issue, claim, end, wait } = codes()
  const late = issue('tv', 'casa')
  wait(5 * MINUTES)
  expect(claim(late, 'casa', 'celular')).toEqual({ refused: 'expired' })
  const replaced = issue('tv', 'casa')
  const current = issue('tv', 'casa')
  expect(claim(replaced, 'casa', 'celular')).toEqual({ refused: 'expired' })
  end('tv')
  expect(claim(current, 'casa', 'celular')).toEqual({ refused: 'expired' })
  expect(claim('AAAAAAAA', 'casa', 'celular')).toEqual({ refused: 'invalid' })
})

test('a code goes back when the connection could not be saved', () => {
  const { issue, claim, restore } = codes()
  const code = issue('tv', 'casa')
  claim(code, 'casa', 'celular')
  restore(code)
  expect(claim(code, 'casa', 'celular')).toEqual({ tv: 'tv', first: true })
})
