// A Resenha's start on the Feed. The stories play the cards, the empty
// hint and "Carregar mais" (`feed.stories.tsx`).
import { describe, expect, it } from 'vite-plus/test'
import { excerpt } from './excerpt'

describe('excerpt', () => {
  it('keeps a short text and cuts a long one at a word', () => {
    expect(excerpt('curto')).toBe('curto')
    expect(excerpt('um dois três quatro', 10)).toBe('um dois…')
    expect(excerpt('abcdefghijklmno', 10)).toBe('abcdefghij…')
  })
})
