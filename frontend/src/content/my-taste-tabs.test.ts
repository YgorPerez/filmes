import { describe, expect, it } from 'vite-plus/test'
import { myTastePath, myTasteTab } from './my-taste-tabs'

describe('Meu gosto’s tabs (#926)', () => {
  it('opens on Gosto, or the tab the query names', () => {
    expect(myTasteTab({})).toBe('gosto')
    expect(myTasteTab({ aba: 'avisos' })).toBe('avisos')
    expect(myTasteTab({ aba: 'outra' })).toBe('gosto')
  })

  it('comes back to the tab of the form that posted', () => {
    expect(myTasteTab({ em: 'vetos', feito: 'gravado' })).toBe('gosto')
    expect(myTasteTab({ em: 'ajuste-cast' })).toBe('afinar')
    expect(myTasteTab({ em: 'declarados', feito: 'gravado' })).toBe('afinar')
    expect(myTasteTab({ editar: 'declarados:abc123' })).toBe('afinar')
    expect(myTasteTab({ editar: 'vetos:abc123' })).toBe('gosto')
    expect(myTasteTab({ em: 'nome', erro: 'nome-usado' })).toBe('conta')
    expect(myTasteTab({ em: 'cuidam' })).toBe('conta')
    expect(myTasteTab({ perfil: 'fechado' })).toBe('conta')
    expect(myTasteTab({ moderacao: 'desbloqueado' })).toBe('conta')
    expect(myTasteTab({ restaurar: 'abc' })).toBe('dados')
    expect(myTasteTab({ 'restauro-erro': 'falha' })).toBe('dados')
    expect(myTasteTab({ erro: 'meus-dados' })).toBe('dados')
    expect(myTasteTab({ stremio: 'conectado' })).toBe('dados')
    expect(myTasteTab({ programa: 'salvo' })).toBe('gosto')
  })

  it('gives each tab its address', () => {
    expect(myTastePath('gosto')).toBe('/meu-gosto')
    expect(myTastePath('dados', 'conector')).toBe(
      '/meu-gosto?aba=dados#conector',
    )
  })
})
