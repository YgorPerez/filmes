import { describe, expect, it } from 'vite-plus/test'
import { myTastePath, myTasteTab } from './my-taste-tabs'

describe('Meu gosto’s tabs (#926)', () => {
  it('opens on Gosto, or the tab the query names', () => {
    expect(myTasteTab({})).toBe('gosto')
    expect(myTasteTab({ aba: 'avisos' })).toBe('avisos')
    expect(myTasteTab({ aba: 'outra' })).toBe('gosto')
  })

  it('an old Ajustes link lands on O que você disse (#1300)', () => {
    expect(myTasteTab({ aba: 'afinar' })).toBe('disse')
  })

  it('comes back to the tab of the form that posted', () => {
    expect(myTasteTab({ em: 'vetos', feito: 'gravado' })).toBe('disse')
    expect(myTasteTab({ em: 'declarados', feito: 'gravado' })).toBe('disse')
    expect(myTasteTab({ editar: 'declarados:abc123' })).toBe('disse')
    expect(myTasteTab({ editar: 'vetos:abc123' })).toBe('disse')
    expect(myTasteTab({ em: 'vistos', feito: 'gravado' })).toBe('gosto')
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
