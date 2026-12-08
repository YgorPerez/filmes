// A Fonte by the Sessão's day, not its id (#1044, #1088).
import { describe, expect, it } from 'vite-plus/test'
import { sessionSourceText, sourceText } from './source-text'

describe('a Sessão as a Fonte', () => {
  it('is its day on the Cartaz, the relay kept', () => {
    expect(sessionSourceText('cartaz 2026-11-25-lilise-2')).toBe(
      'Sessão de 25 nov',
    )
    expect(
      sessionSourceText('Feedback da Sessão 2026-11-22, repassado por você'),
    ).toBe('Sessão de 22 nov, repassado por você')
    expect(sessionSourceText('Letterboxd do Bruno')).toBe('Letterboxd do Bruno')
  })

  it('is its day on her own pages, without the relay', () => {
    expect(
      sourceText('Feedback da Sessão 2026-11-22-ana, repassado pelo Dono'),
    ).toBe('Sessão de 22 nov')
  })
})
