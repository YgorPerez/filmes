// The Galeria's address (#556): every filter lives in the query, so a
// filtered Galeria is a link; what the query says becomes the engine's
// request, and the links of the page rebuild the query.
import { describe, expect, it } from 'vite-plus/test'
import {
  browseRequestOf,
  filtersOn,
  galleryHref,
  gallerySearch,
  MAX_PAGES,
} from './gallery-search'

describe('gallerySearch', () => {
  it('reads every filter, as the URL or the router hands it', () => {
    expect(
      gallerySearch({
        genero: 'Drama',
        decada: '1990',
        pais: 'Q155',
        idioma: 'Q5146',
        nota: 7.5,
        votos: '10000',
        visto: 'nao',
        lista: 'sim',
        ordem: 'titulo',
        paginas: 3,
      }),
    ).toEqual({
      genero: 'Drama',
      decada: 1990,
      pais: 'Q155',
      idioma: 'Q5146',
      nota: 7.5,
      votos: 10000,
      visto: 'nao',
      lista: 'sim',
      ordem: 'titulo',
      paginas: 3,
    })
  })

  it('drops what is not a filter value, so a broken link is the plain Galeria', () => {
    expect(
      gallerySearch({
        genero: '',
        decada: '1995',
        pais: 'Brasil',
        idioma: 'Q1; drop',
        nota: '11',
        votos: '-3',
        visto: 'talvez',
        lista: 'nao',
        ordem: 'acaso',
        paginas: '0',
      }),
    ).toEqual({})
    expect(gallerySearch({ paginas: 500 })).toEqual({ paginas: MAX_PAGES })
    // The default order and the first page say nothing.
    expect(gallerySearch({ ordem: 'votos', paginas: '1' })).toEqual({})
  })
})

describe('browseRequestOf', () => {
  it('turns the query into the engine’s filters for the Pessoa who looks', () => {
    expect(
      browseRequestOf(
        {
          genero: 'Comedy',
          decada: 1990,
          pais: 'Q155',
          idioma: 'Q5146',
          nota: 7,
          votos: 1000,
          visto: 'nao',
          lista: 'sim',
          ordem: 'ano',
        },
        'bruno',
      ),
    ).toEqual({
      genres: ['Comedy'],
      since: 1990,
      until: 1999,
      country: 'Q155',
      language: 'Q5146',
      minRating: 7,
      minVotes: 1000,
      person: 'bruno',
      seen: 'unseen',
      onWatchlist: true,
      sort: 'year',
    })
    expect(browseRequestOf({}, 'bruno')).toEqual({ sort: 'votes' })
    expect(browseRequestOf({ visto: 'sim', ordem: 'nota' }, 'iara')).toEqual({
      person: 'iara',
      seen: 'seen',
      sort: 'rating',
    })
  })
})

describe('galleryHref', () => {
  it('writes the query back in a fixed order, the plain Galeria with none', () => {
    expect(galleryHref({})).toBe('/galeria')
    expect(
      galleryHref({ visto: 'nao', genero: 'Drama', paginas: 2, nota: 7.5 }),
    ).toBe('/galeria?genero=Drama&nota=7.5&visto=nao&paginas=2')
  })
})

describe('filtersOn', () => {
  it('counts the filters, not the order nor the page', () => {
    expect(filtersOn({})).toBe(0)
    expect(
      filtersOn({ genero: 'Drama', visto: 'nao', ordem: 'ano', paginas: 3 }),
    ).toBe(2)
  })
})

describe('Clima (#557)', () => {
  it('reads one or more Climas, from the chips of a GET form or a link', () => {
    // The form sends `clima` once per chip; the router may hand an array.
    expect(gallerySearch({ clima: ['assustador', 'pra rir'] })).toEqual({
      clima: 'assustador,pra rir',
    })
    expect(gallerySearch({ clima: 'romântico,ação,romântico' })).toEqual({
      clima: 'romântico,ação',
    })
    expect(gallerySearch({ clima: ['', 'x<y>'] })).toEqual({})
  })

  it('asks the engine for the Climas and writes them back in the link', () => {
    expect(browseRequestOf({ clima: 'assustador,pra rir' }, 'bruno')).toEqual({
      moods: ['assustador', 'pra rir'],
      sort: 'votes',
    })
    expect(galleryHref({ clima: 'pra rir', genero: 'Drama' })).toBe(
      '/galeria?genero=Drama&clima=pra+rir',
    )
    expect(filtersOn({ clima: 'assustador,pra rir' })).toBe(1)
  })
})

describe('streaming services (#559)', () => {
  it('reads the services by TMDB provider id, from chips or a link, each once', () => {
    expect(gallerySearch({ servico: ['8', '337'] })).toEqual({
      servico: '8,337',
    })
    expect(gallerySearch({ servico: '8,8,abc,0,337' })).toEqual({
      servico: '8,337',
    })
    expect(gallerySearch({ servico: 'abc' })).toEqual({})
  })

  it('asks the engine for the services and writes them back in the link', () => {
    const search = gallerySearch({ servico: '8,337', genero: 'Drama' })

    expect(browseRequestOf(search, 'ygor').services).toEqual([8, 337])
    expect(galleryHref(search)).toBe('/galeria?genero=Drama&servico=8%2C337')
    expect(filtersOn(search)).toBe(2)
  })
})

describe('Filmes / Séries (#531)', () => {
  it('reads `tipo=serie` as the Séries de TV, anything else as films', () => {
    expect(gallerySearch({ tipo: 'serie' })).toEqual({ tipo: 'serie' })
    expect(gallerySearch({ tipo: 'filme' })).toEqual({})
    expect(gallerySearch({ tipo: 'episodio' })).toEqual({})
  })

  it('asks the engine for one kind and keeps it first in the link, not as a filter', () => {
    const search = gallerySearch({ tipo: 'serie', genero: 'Drama' })
    expect(browseRequestOf(search, 'ygor').kind).toBe('show')
    expect(browseRequestOf({}, 'ygor').kind).toBeUndefined()
    expect(galleryHref(search)).toBe('/galeria?tipo=serie&genero=Drama')
    expect(filtersOn(search)).toBe(1)
  })
})

describe('the shelves (#658)', () => {
  it('reads a curated list, an award won or nominated and the top rated', () => {
    expect(
      gallerySearch({
        curadoria: 'Q1204187',
        premio: 'Q179808-indicado',
        maior_nota: 'sim',
      }),
    ).toEqual({
      curadoria: 'Q1204187',
      premio: 'Q179808-indicado',
      maior_nota: 'sim',
    })
    expect(
      gallerySearch({ curadoria: 'x', premio: 'Q1-outro', maior_nota: 'x' }),
    ).toEqual({})
  })

  it('asks the engine for them and writes them back in the link', () => {
    const won = gallerySearch({ premio: 'Q179808', maior_nota: 'sim' })
    const nominated = gallerySearch({
      premio: 'Q179808-indicado',
      curadoria: 'Q42369',
    })

    expect(browseRequestOf(won, 'ygor')).toMatchObject({
      award: 'Q179808',
      awardStatus: 'won',
      topRated: true,
    })
    expect(browseRequestOf(nominated, 'ygor')).toMatchObject({
      award: 'Q179808',
      awardStatus: 'nominated',
      curatedList: 'Q42369',
    })
    expect(galleryHref(nominated)).toBe(
      '/galeria?curadoria=Q42369&premio=Q179808-indicado',
    )
    expect(filtersOn(won)).toBe(2)
  })
})
