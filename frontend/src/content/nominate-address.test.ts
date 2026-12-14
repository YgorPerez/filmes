import { describe, expect, it } from 'vite-plus/test'
import {
  nominatePath,
  nominateSearch,
  ownNominatePath,
} from './nominate-address'
import { checkFilms } from './nominate-check'
import {
  askedLinkPage,
  pickedLinkPath,
  sessionLinkHome,
} from './session-link-address'

{
  // The Indicação's address (#506): the page's path and its search.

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
      expect(nominateSearch({ buscar: ' farol ' }).buscar).toBe('farol')
    })

    it('drops an empty refusal and any other failure value', () => {
      const search = nominateSearch({ recusa: '', erro: '2' })
      expect(search.recusa).toBeUndefined()
      expect(search.erro).toBeUndefined()
      expect(nominateSearch({ recusa: 3 }).recusa).toBeUndefined()
    })
  })
}

{
  // The films an Indicação's check takes (#1077): IMDb ids only, each once,
  // at most one search's.

  it('keeps IMDb ids, each once, in order', () => {
    expect(checkFilms(['tt1', 'x', 'tt2', 'tt1', 3, 'Q1'])).toEqual([
      'tt1',
      'tt2',
    ])
    expect(checkFilms('tt1')).toEqual([])
  })

  it('takes at most one search', () => {
    const many = Array.from({ length: 40 }, (_, i) => `tt${i}`)
    expect(checkFilms(many)).toHaveLength(30)
  })
}

{
  // The Link da Sessão's addresses: where its child pages go back to, the
  // page a link asked for, and where a name on its first screen leads.

  describe('the Link da Sessão address', () => {
    it('goes back to the film list only with the Session and its key', () => {
      expect(
        sessionLinkHome({ sessao: 's', chave: 'k', presente: 'iara' }),
      ).toBe('/participar?sessao=s&chave=k&presente=iara')
      expect(
        sessionLinkHome({ sessao: 's', chave: undefined, presente: undefined }),
      ).toBeNull()
      expect(
        sessionLinkHome({ sessao: undefined, chave: 'k', presente: undefined }),
      ).toBeNull()
    })

    it('keeps a child page the link asked for, else the names', () => {
      expect(askedLinkPage('/participar/votar/')).toBe('/participar/votar')
      expect(askedLinkPage('/participar/perguntas')).toBe(
        '/participar/perguntas',
      )
      expect(askedLinkPage('/participar/outra')).toBe('/participar')
      expect(askedLinkPage('/participar')).toBe('/participar')
    })

    it('leads a name to the asked page as that Presente', () => {
      expect(pickedLinkPath('s', 'k', 'quim', '/participar/votar')).toBe(
        '/participar/votar?sessao=s&chave=k&presente=quim',
      )
    })
  })
}
