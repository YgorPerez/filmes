import { expect, test } from 'vite-plus/test'
import { connectCodes } from './connect-codes'

function codes() {
  let now = 0
  const kept = connectCodes(() => now)
  return { ...kept, wait: (ms: number) => (now += ms) }
}
const MINUTES = 60_000

test('a code connects once, and then says it was used', () => {
  const { issue, claim } = codes()
  const code = issue('tv', 'casa')
  expect(code).toMatch(/^[A-HJ-NP-Z]{8}$/)
  expect(claim(code, 'casa')).toEqual({ tv: 'tv' })
  expect(claim(code, 'casa')).toEqual({ refused: 'used' })
})

test('a code of another Casa is refused and still works in its own', () => {
  const { issue, claim } = codes()
  const code = issue('tv', 'casa')
  expect(claim(code, 'outra-casa')).toEqual({ refused: 'household' })
  expect(claim(code, 'casa')).toEqual({ tv: 'tv' })
})

test('a code lasts five minutes, or until its TV asks for another or leaves', () => {
  const { issue, claim, end, wait } = codes()
  const late = issue('tv', 'casa')
  wait(5 * MINUTES)
  expect(claim(late, 'casa')).toEqual({ refused: 'expired' })
  const replaced = issue('tv', 'casa')
  const current = issue('tv', 'casa')
  expect(claim(replaced, 'casa')).toEqual({ refused: 'expired' })
  end('tv')
  expect(claim(current, 'casa')).toEqual({ refused: 'expired' })
  expect(claim('AAAAAAAA', 'casa')).toEqual({ refused: 'invalid' })
})

test('a code goes back when the connection could not be saved', () => {
  const { issue, claim, restore } = codes()
  const code = issue('tv', 'casa')
  claim(code, 'casa')
  restore(code)
  expect(claim(code, 'casa')).toEqual({ tv: 'tv' })
})
