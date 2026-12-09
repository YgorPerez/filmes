// A service's initials (#938): the first letter of its first two words.
import { expect, it } from 'vite-plus/test'
import { initialsOf } from './initials'

it('takes the first letter of the first two words', () => {
  expect(initialsOf('Disney+')).toBe('D')
  expect(initialsOf('Claro TV+')).toBe('CT')
  expect(initialsOf('MUBI')).toBe('M')
  expect(initialsOf('Telecine Amazon Channel')).toBe('TA')
})
