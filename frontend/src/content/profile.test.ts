import { describe, expect, it } from 'vite-plus/test'
import { profileNotice, profilePageNumber } from './profile'

describe('the Perfil query', () => {
  it('keeps only a page from 1, else the first', () => {
    expect(profilePageNumber('3')).toBe(3)
    for (const value of ['0', '-1', '1.5', 'x', undefined])
      expect(profilePageNumber(value)).toBe(1)
  })

  it('keeps only a notice the switch says', () => {
    expect(profileNotice('fechado')).toBe('fechado')
    expect(profileNotice('aberto')).toBe('aberto')
    expect(profileNotice('outro')).toBeUndefined()
    expect(profileNotice(3)).toBeUndefined()
  })
})
