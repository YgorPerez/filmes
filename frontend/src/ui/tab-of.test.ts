import { describe, expect, it } from 'vite-plus/test'
import { tabOf } from './tab-of'

describe('the tab of an address', () => {
  it.each([
    ['/', 'today'],
    ['/sessoes', 'today'],
    ['/sessoes/2026-11-20-1/contar', 'today'],
    ['/prateleiras/pra-rir', 'today'],
    ['/explorar', 'explore'],
    ['/galeria/avaliar', 'explore'],
    ['/lancamentos', 'explore'],
    ['/chegou', 'explore'],
    ['/buscar', 'explore'],
    ['/filme/tt9000101', 'explore'],
    ['/serie/tt9000301', 'explore'],
    ['/nome/Q9000001', 'explore'],
    ['/amigos', 'friends'],
    ['/feed', 'friends'],
    ['/pessoas', 'friends'],
    ['/pessoas/iara', 'friends'],
    ['/u/iara/lista/abc', 'friends'],
    ['/voce', 'you'],
    ['/meu-gosto/notas', 'you'],
    ['/diario', 'you'],
    ['/historico', 'you'],
    ['/listas/abc', 'you'],
    ['/casas/nova', 'you'],
    ['/operacoes', 'you'],
    ['/pessoas/bruno/estatisticas', 'you'],
    ['/u/bruno', 'you'],
  ] as const)('%s is under %s', (path, tab) => {
    expect(tabOf(path, 'bruno')).toBe(tab)
  })

  it('marks none on the 404 or an address under no tab', () => {
    expect(tabOf('', 'bruno')).toBeUndefined()
    expect(tabOf('/sessoesx', 'bruno')).toBeUndefined()
  })

  it('does not take another Pessoa whose slug starts like hers for hers', () => {
    expect(tabOf('/pessoas/brunoa', 'bruno')).toBe('friends')
  })
})
