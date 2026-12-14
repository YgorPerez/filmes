import { describe, expect, it } from 'vite-plus/test'
import {
  browseRequestOf,
  filtersOn,
  galleryHref,
  gallerySearch,
  offerField,
  offersOf,
  searchOnly,
} from './gallery-search'
import {
  defaultParseSearch,
  defaultStringifySearch,
} from '@tanstack/react-router'

{
  // The Galeria's offer types and year shortcuts in the address (#1177):
  // `oferta` only beside a service, in one order, and never the default;
  // `ano` one of two; each becomes the engine's request.

  describe('oferta', () => {
    it('reads a comma list or a form’s repeated field, in the address’s order', () => {
      expect(gallerySearch({ servico: '8', oferta: 'compra,aluguel' })).toEqual(
        {
          servico: 8,
          oferta: 'aluguel,compra',
        },
      )
      expect(
        gallerySearch({ servico: '8', oferta: ['gratis', 'aluguel', 'x'] }),
      ).toEqual({ servico: 8, oferta: 'gratis,aluguel' })
    })

    it('is dropped when it says the default, nothing, or with no service on', () => {
      expect(
        gallerySearch({ servico: '8', oferta: 'gratis,assinatura' }),
      ).toEqual({ servico: 8 })
      expect(gallerySearch({ servico: '8', oferta: 'nada' })).toEqual({
        servico: 8,
      })
      expect(gallerySearch({ genero: 'Drama', oferta: 'aluguel' })).toEqual({
        genero: 'Drama',
      })
      expect(gallerySearch({ 'sem-servico': '8', oferta: 'aluguel' })).toEqual({
        'sem-servico': 8,
        oferta: 'aluguel',
      })
    })

    it('says which offers count, the default with none', () => {
      expect(offersOf({})).toEqual(['assinatura', 'gratis'])
      expect(offersOf({ oferta: 'aluguel,compra' })).toEqual([
        'aluguel',
        'compra',
      ])
      // A form's repeated field, before the address is rewritten.
      expect(offersOf({ oferta: ['compra', 'aluguel'] })).toEqual([
        'aluguel',
        'compra',
      ])
      expect(offerField([])).toBeUndefined()
      expect(offerField(['compra'])).toBe('compra')
    })

    it('goes in the link and becomes the request’s offer types', () => {
      const search = gallerySearch({
        servico: '8',
        oferta: 'assinatura,aluguel',
      })

      expect(galleryHref(search)).toBe(
        '/explorar?servico=8&oferta=assinatura%2Caluguel',
      )
      expect(browseRequestOf(search, 'bruno').offerTypes).toEqual([
        'subscription',
        'rent',
      ])
      expect(
        browseRequestOf({ servico: 8 }, 'bruno').offerTypes,
      ).toBeUndefined()
      expect(filtersOn(search)).toBe(2)
    })
  })

  describe('ano', () => {
    it('is “este” or “passado”, anything else dropped', () => {
      expect(gallerySearch({ ano: 'este' })).toEqual({ ano: 'este' })
      expect(gallerySearch({ ano: 'passado' })).toEqual({ ano: 'passado' })
      expect(gallerySearch({ ano: '2024' })).toEqual({})
    })

    it('becomes the request’s year shortcut, which the engine counts from Today', () => {
      expect(browseRequestOf({ ano: 'este' }, 'bruno').releaseYear).toBe('this')
      expect(browseRequestOf({ ano: 'passado' }, 'bruno').releaseYear).toBe(
        'last',
      )
      expect(browseRequestOf({}, 'bruno').releaseYear).toBeUndefined()
      expect(galleryHref({ ano: 'passado', ordem: 'nota' })).toBe(
        '/explorar?ano=passado&ordem=nota',
      )
      expect(filtersOn({ ano: 'este' })).toBe(1)
    })
  })
}

{
  // The Galeria's address (#556): every filter lives in the query, so a
  // filtered Galeria is a link; what the query says becomes the engine's
  // request, and the links of the page rebuild the query.

  describe('gallerySearch', () => {
    it('reads the plain form’s three-way seats over the two fields (#1294)', () => {
      expect(
        gallerySearch({
          genero: 'Drama,Comedy',
          'genero~Drama': '',
          'genero~Horror': 'sem',
          'pais~Q155': 'so',
          'decada~1995': 'so',
        }),
      ).toEqual({ genero: 'Comedy', 'sem-genero': 'Horror', pais: 'Q155' })
    })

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
        }),
      ).toEqual({})
      // The default order says nothing, and the pages are not in the address
      // (#894): an old link with `paginas` opens the first.
      expect(gallerySearch({ ordem: 'votos', paginas: '3' })).toEqual({})
    })
  })

  describe('browseRequestOf', () => {
    it('turns the query into the engine’s filters for the Pessoa who looks', () => {
      expect(
        browseRequestOf(
          {
            genero: 'Comedy',
            decada: '1990',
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
        include: {
          genres: ['Comedy'],
          countries: ['Q155'],
          languages: ['Q5146'],
          decades: [1990],
        },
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

    it('maps the orders of #1543, Nota prevista about whoever it is for', () => {
      expect(
        (['prevista', 'antigos', 'curtos', 'longos'] as const).map(
          (ordem) => browseRequestOf({ ordem }, 'iara').sort,
        ),
      ).toEqual(['predicted', 'oldest', 'shortest', 'longest'])
      expect(browseRequestOf({ ordem: 'prevista' }, 'iara').person).toBe('iara')
      expect(gallerySearch({ ordem: 'curtos' })).toEqual({ ordem: 'curtos' })
    })
  })

  describe('galleryHref', () => {
    it('links saga, composer and studio filters by QID on both sides', () => {
      const search = gallerySearch({
        saga: 'Q1,Q2',
        compositor: 'Q3',
        'sem-estudio': 'Q4',
        estudio: 'wrong',
      })
      expect(galleryHref(search)).toBe(
        '/explorar?saga=Q1%2CQ2&compositor=Q3&sem-estudio=Q4',
      )
      expect(browseRequestOf(search, 'bruno')).toMatchObject({
        include: { sagas: ['Q1', 'Q2'], composers: ['Q3'] },
        exclude: { studios: ['Q4'] },
      })
      expect(filtersOn(search)).toBe(4)
    })

    it('writes the query back in a fixed order, the plain Galeria with none', () => {
      expect(galleryHref({})).toBe('/explorar')
      expect(galleryHref({ visto: 'nao', genero: 'Drama', nota: 7.5 })).toBe(
        '/explorar?genero=Drama&nota=7.5&visto=nao',
      )
    })
  })

  describe('Classificação até (#1102)', () => {
    it('reads a badge from L to 16, an age as a number the router writes plainly', () => {
      expect(gallerySearch({ classificacao: 'L' })).toEqual({
        classificacao: 'L',
      })
      expect(gallerySearch({ classificacao: '12' })).toEqual({
        classificacao: 12,
      })
      expect(gallerySearch({ classificacao: 12 })).toEqual({
        classificacao: 12,
      })
      for (const off of ['18', '6', 'livre', ''])
        expect(gallerySearch({ classificacao: off })).toEqual({})
      expect(defaultStringifySearch({ classificacao: 12 })).toBe(
        '?classificacao=12',
      )
      expect(
        gallerySearch(defaultParseSearch('?classificacao=10&genero=Animation')),
      ).toEqual({ genero: 'Animation', classificacao: 10 })
    })

    it('asks the engine for the badge, counts as a filter and goes into the link', () => {
      expect(browseRequestOf({ classificacao: 12 }, 'bruno')).toEqual({
        maxAgeRating: '12',
        sort: 'votes',
      })
      expect(browseRequestOf({ classificacao: 'L' }, 'bruno')).toMatchObject({
        maxAgeRating: 'L',
      })
      expect(filtersOn({ classificacao: 'L', nota: 8 })).toBe(2)
      expect(galleryHref({ classificacao: 14, genero: 'Drama' })).toBe(
        '/explorar?genero=Drama&classificacao=14',
      )
    })
  })

  describe('filtersOn', () => {
    it('counts the filters, not the order', () => {
      expect(filtersOn({})).toBe(0)
      expect(filtersOn({ genero: 'Drama', visto: 'nao', ordem: 'ano' })).toBe(2)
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
      expect(browseRequestOf({ clima: 'assustador,pra rir' }, 'bruno')).toEqual(
        {
          include: { moods: ['assustador', 'pra rir'] },
          sort: 'votes',
        },
      )
      expect(galleryHref({ clima: 'pra rir', genero: 'Drama' })).toBe(
        '/explorar?genero=Drama&clima=pra+rir',
      )
      // Each value on is a filter on the band (#989).
      expect(filtersOn({ clima: 'assustador,pra rir' })).toBe(2)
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

      expect(browseRequestOf(search, 'ygor').include?.services).toEqual([
        8, 337,
      ])
      expect(galleryHref(search)).toBe('/explorar?genero=Drama&servico=8%2C337')
      expect(filtersOn(search)).toBe(3)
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
      expect(galleryHref(search)).toBe('/explorar?tipo=serie&genero=Drama')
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
        include: { awards: ['Q179808'] },
        awardStatus: 'won',
        topRated: true,
      })
      expect(browseRequestOf(nominated, 'ygor')).toMatchObject({
        include: { awards: ['Q179808'], curatedLists: ['Q42369'] },
        awardStatus: 'nominated',
      })
      expect(galleryHref(nominated)).toBe(
        '/explorar?premio=Q179808-indicado&curadoria=Q42369',
      )
      expect(filtersOn(won)).toBe(2)
    })
  })

  describe('the address the router writes (#1040)', () => {
    it('writes one decade or one service plainly, and reads it back the same', () => {
      const search = gallerySearch({ decada: '1990', servico: '8' })
      const written = defaultStringifySearch(search)
      expect(written).toBe('?decada=1990&servico=8')
      expect(gallerySearch(defaultParseSearch(written))).toEqual(search)
      expect(
        defaultStringifySearch(gallerySearch({ decada: '1990,2000' })),
      ).toBe('?decada=1990%2C2000')
    })
  })

  describe('include and exclude (#989)', () => {
    it('reads each list filter twice, what to include and what to exclude', () => {
      const search = gallerySearch({
        genero: ['Drama', 'Comedy'],
        'sem-genero': 'Horror',
        'sem-clima': 'tenso',
        'sem-decada': '1980,1985',
        com: 'Q1',
        'sem-com': 'Q2,nome',
        tag: 'heist',
        'sem-servico': 8,
      })

      expect(search).toEqual({
        genero: 'Drama,Comedy',
        'sem-genero': 'Horror',
        'sem-clima': 'tenso',
        'sem-decada': 1980,
        'sem-servico': 8,
        tag: 'heist',
        com: 'Q1',
        'sem-com': 'Q2',
      })
      expect(browseRequestOf(search, 'ygor')).toEqual({
        include: {
          genres: ['Drama', 'Comedy'],
          tags: ['heist'],
          people: ['Q1'],
        },
        exclude: {
          genres: ['Horror'],
          moods: ['tenso'],
          decades: [1980],
          services: [8],
          people: ['Q2'],
        },
        sort: 'votes',
      })
      expect(filtersOn(search)).toBe(9)
    })

    it('takes a value both included and excluded as excluded', () => {
      expect(gallerySearch({ genero: 'Drama', 'sem-genero': 'Drama' })).toEqual(
        {
          'sem-genero': 'Drama',
        },
      )
    })

    it('writes both fields in the link, next to each other', () => {
      expect(galleryHref({ genero: 'Drama', 'sem-genero': 'Horror' })).toBe(
        '/explorar?genero=Drama&sem-genero=Horror',
      )
    })

    it('keeps the title search, trimmed, apart from the filters (#1478)', () => {
      const search = gallerySearch({ q: '  horas ', genero: 'Drama' })
      expect(search).toEqual({ q: 'horas', genero: 'Drama' })
      expect(gallerySearch({ q: '   ' })).toEqual({})
      expect(galleryHref(search)).toBe('/explorar?q=horas&genero=Drama')
      expect(filtersOn(search)).toBe(1)
      expect(searchOnly({ ...search, tipo: 'serie' })).toEqual({
        tipo: 'serie',
        q: 'horas',
      })
      expect(browseRequestOf(search, 'bruno').q).toBe('horas')
    })
  })

  it('keeps the Lista from progress apart from the watchlist', () => {
    const search = gallerySearch(
      defaultParseSearch('?lista_id=a1b2c3d4e5&visto=nao'),
    )
    expect(galleryHref(search)).toBe('/explorar?lista_id=a1b2c3d4e5&visto=nao')
    expect(browseRequestOf(search, 'ana')).toEqual({
      person: 'ana',
      filmList: 'a1b2c3d4e5',
      seen: 'unseen',
      sort: 'votes',
    })
    expect(gallerySearch({ lista_id: 'bad' })).toEqual({})
  })
}
