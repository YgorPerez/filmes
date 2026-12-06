// The Indicação's address (#506): the page's path and its search.
import { describe, expect, it } from 'vite-plus/test'
import {
  nominatePath,
  nominateSearch,
  ownNominatePath,
} from './nominate-address'

describe('the Indicação address', () => {
  it('carries the link and the chosen Presente', () => {
    expect(nominatePath('s', 'k', 'iara')).toBe(
      '/participar/indicar?sessao=s&chave=k&presente=iara',
    )
  })

  it("opens the Dono's own Indicação from her Cartaz's link", () => {
    expect(
      ownNominatePath('https://x.test/participar?sessao=s&chave=k', 'ygor'),
    ).toBe('/participar/indicar?sessao=s&chave=k&presente=ygor')
    expect(ownNominatePath('https://x.test/participar', 'ygor')).toBe(
      '/participar/indicar?sessao=&chave=&presente=ygor',
    )
  })

  it("keeps the engine's refusal, cut, and the failure flag", () => {
    const search = nominateSearch({
      sessao: 's',
      recusa: 'x'.repeat(400),
      erro: '1',
    })
    expect(search.recusa).toHaveLength(300)
    expect(search.erro).toBe(1)
    expect(nominateSearch({ erro: 1 }).erro).toBe(1)
  })

  it('trims the search', () => {
    expect(nominateSearch({ buscar: ' farol ' }).buscar).toBe('farol')
  })

  it('drops an empty refusal and any other failure value', () => {
    const search = nominateSearch({ recusa: '', erro: '2' })
    expect(search.recusa).toBeUndefined()
    expect(search.erro).toBeUndefined()
    expect(nominateSearch({ recusa: 3 }).recusa).toBeUndefined()
  })
})
