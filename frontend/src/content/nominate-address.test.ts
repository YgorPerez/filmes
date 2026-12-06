// The Indicação's address (#506): the page's search and the Dono's way in
// from her Cartaz.
import { describe, expect, it } from 'vite-plus/test'
import { nominateSearch, ownNominatePath } from './nominate-address'

describe('the Indicação address', () => {
  it('reads the refusal and the failure, and drops what is not one', () => {
    expect(
      nominateSearch({
        sessao: 's',
        chave: 'k',
        presente: 'iara',
        buscar: ' farol ',
        recusa: 'já está na lista',
        erro: '1',
      }),
    ).toMatchObject({ buscar: 'farol', recusa: 'já está na lista', erro: 1 })
    expect(nominateSearch({ erro: 1 }).erro).toBe(1)
    expect(nominateSearch({ recusa: 'x'.repeat(400) }).recusa).toHaveLength(300)
    const empty = nominateSearch({ recusa: '', erro: '2' })
    expect(empty.recusa).toBeUndefined()
    expect(empty.erro).toBeUndefined()
    expect(nominateSearch({ recusa: 3 }).recusa).toBeUndefined()
  })

  it('opens the Dono’s Indicação from the link of her Cartaz', () => {
    expect(
      ownNominatePath(
        'https://cinema.example/participar?sessao=s&chave=k',
        'ygor',
      ),
    ).toBe('/participar/indicar?sessao=s&chave=k&presente=ygor')
    expect(ownNominatePath('https://cinema.example/participar', 'ygor')).toBe(
      '/participar/indicar?sessao=&chave=&presente=ygor',
    )
  })
})
