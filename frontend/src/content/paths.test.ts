import { calendarSearch, releaseViews } from '@filmes/finder/episode-calendar'
import { PRESENT_CHILD } from '@filmes/finder/ask-fields'
import { castPath } from '@filmes/finder/cast-address'
import { tvGuidePath } from '@filmes/finder/tv-guide'
import { describe, expect, it } from 'vite-plus/test'
import {
  CAST_PAGE,
  episodeNoticePath,
  guestImportPostPath,
  guestJoinSearch,
  guestImportSearch,
  askedLinkPage,
  pickedLinkPath,
  sessionLinkHome,
  filmCinemaPath,
  googleLoginPath,
  loginBack,
  signInPath,
  QUEUE_PATH,
  tabPath,
  TV_GUIDE_PATH,
  releasesHref,
  releasesRequestOf,
  releasesSearch,
  releasesAskForAPessoa,
  visitorReleasesSearch,
  groupStatsPath,
  publicYearInReviewImagePath,
  publicYearInReviewPath,
  statsPath,
  yearInReviewPath,
} from './paths'
import { restoreSearch } from '#/content/taste-search'
import {
  nameSearch,
  personSearch,
  readProblemParam,
} from '#/content/person-search'
import {
  groupSlugs,
  kindSearch,
  searchKind,
  searchYear,
} from '#/content/stats-search'
import { galleryOf } from '@filmes/finder/stats-gallery'
import {
  browseRequestOf,
  filtersOn,
  galleryHref,
  gallerySearch,
  offerField,
  offersOf,
  searchOnly,
  badgeForAge,
  ratingModeFor,
  isPeopleNotice,
  isPeopleRefusal,
} from './gallery-search'
import {
  defaultParseSearch,
  defaultStringifySearch,
} from '@tanstack/react-router'
import { nominatePath, nominateSearch, ownNominatePath } from './catalog-search'
import { checkFilms } from './sessions'
import { parseAction, formProblem, problemParam, spotOf } from './person-form'
import {
  draftOf,
  parseSessionEdit,
  parseRestrictions,
  parseSessionRequest,
  PRESENT_CHILD_SHOWN,
  presetChildAge,
} from './request-form'
import { personActionInput } from '#/content/people-mutations'
import { profileNotice, profilePageNumber } from './owner'
import {
  slugList,
  groupReviewAddress as groupReview,
  pairOfSlugs,
  statsAddress,
  entriesPage,
  titlesPage,
  pathYear,
  reviewAddress,
  publicReviewAddress,
  publicStatsAddress,
} from './stats'

describe('paths', () => {
  // A guest on the Link da Sessão: what her name's refusal and her import's
  // outcome read from the address, and where the import posts.

  const LINK = { sessao: 's', chave: 'k', presente: 'quim' }

  describe('the guest on the Link da Sessão', () => {
    it('reads why her name was refused, the Dono’s quota included (#527)', () => {
      expect(guestJoinSearch({ ...LINK, entrada: 'limite' }).entrada).toBe(
        'limite',
      )
      expect(guestJoinSearch({ ...LINK, entrada: 'outra' }).entrada).toBe(
        undefined,
      )
    })

    it('reads an import refusal the link can give, and none it never gives', () => {
      expect(guestImportSearch({ ...LINK, erro: 'arquivo' }).erro).toBe(
        'arquivo',
      )
      expect(guestImportSearch({ ...LINK, erro: 'trakt-sem' }).erro).toBe(
        undefined,
      )
      expect(guestImportSearch({ ...LINK, erro: 'limite-imports' }).erro).toBe(
        undefined,
      )
      expect(guestImportSearch({ ...LINK, erro: 'nada' }).erro).toBe(undefined)
    })

    it('reads what the import did and its counts, only whole and not negative', () => {
      expect(
        guestImportSearch({ ...LINK, feito: 'novo', notas: '12', vistos: '0' }),
      ).toMatchObject({
        ...LINK,
        feito: 'novo',
        notas: 12,
        vistos: 0,
      })
      expect(
        guestImportSearch({ ...LINK, feito: 'x', notas: '-1', vistos: '1.5' }),
      ).toMatchObject({
        feito: undefined,
        notas: undefined,
        vistos: undefined,
      })
    })

    it('keeps her first step when the router validates its own output again (#1490)', () => {
      const once = guestImportSearch({ ...LINK, inicio: 1 })
      expect(once.inicio).toBe(true)
      // The router writes `inicio: true` back to the address, and reads it
      // back as `true` (or `'true'`): Pular must stay.
      expect(guestImportSearch(once).inicio).toBe(true)
      expect(guestImportSearch({ ...LINK, inicio: 'true' }).inicio).toBe(true)
      expect(guestImportSearch({ ...LINK, inicio: '0' }).inicio).toBe(undefined)
    })

    it('posts the import with the link in the address', () => {
      expect(guestImportPostPath('s', 'k', 'quim')).toBe(
        '/participar/importar/enviar?sessao=s&chave=k&presente=quim',
      )
    })
  })

  it.each(['3.10', '"Quoted"', 'true'])(
    'keeps the exact cinema title %s directly and through sign-in',
    (title) => {
      const path = filmCinemaPath(title)
      expect(defaultParseSearch(path.slice('/cinemas'.length))).toEqual({
        filme: title,
        programacao: 'toda',
      })
      expect(loginBack(path)).toBe(path)
    },
  )

  // The way back of a login (#1175): only a title's own page.

  it('takes a film’s, a series’ or a name’s page, and nothing else', () => {
    const cinema = '/filme/tt9000101#no-cinema'
    expect(loginBack(cinema)).toBe(cinema)
    expect(loginBack('/serie/tt9000101#no-cinema')).toBeUndefined()
    expect(loginBack(cinema + '?extra=yes')).toBeUndefined()
    expect(loginBack('/filme/tt9000101')).toBe('/filme/tt9000101')
    expect(loginBack('/serie/tt9050701')).toBe('/serie/tt9050701')
    expect(loginBack('/nome/Q9000001')).toBe('/nome/Q9000001')
    for (const path of ['/nome/tmdb-person-502', '/estudio/tmdb-company-601'])
      expect(loginBack(path)).toBe(path)
    expect(loginBack('/pais/Q17')).toBe('/pais/Q17')
    for (const other of [
      undefined,
      7,
      '',
      '/operacoes',
      '/filme/x',
      '/filme/tt1/acao',
      '/filme/tt1?a=b',
      '//evil.example/filme/tt1',
      'https://evil.example/filme/tt1',
      '/filme/tt1\n/x',
      '/nome/tt1',
      '/filme/Q1',
      '/nome/Q1/x',
    ])
      expect(loginBack(other)).toBeUndefined()
  })

  it('takes the pages the TV\u2019s QR opens on the phone (#2173)', () => {
    for (const page of [
      '/meu-gosto/importar',
      // The page that waits for MyAnimeList's file (#5146).
      '/meu-gosto/importar?fonte=myanimelist',
      '/meu-gosto/dados',
      '/casas',
    ])
      expect(loginBack(page)).toBe(page)
    for (const other of [
      '/casas/x',
      '/meu-gosto/importar?x=1',
      '/meu-gosto/importar?fonte=imdb',
      '/meu-gosto/importar?fonte=myanimelist&x=1',
      '/meu-gosto/dados?fonte=myanimelist',
      '/casasx',
    ])
      expect(loginBack(other)).toBeUndefined()
  })

  it('takes a Perfil back, never with the code of an invite (#3201)', () => {
    expect(loginBack('/u/ana-2')).toBe('/u/ana-2')
    for (const other of [
      '/u/',
      '/u/ana/x',
      '/u/ana?convite=x',
      '/u/ana#convite=x',
      '//evil.example/u/ana',
      '/u/..',
    ])
      expect(loginBack(other)).toBeUndefined()
  })

  it('takes the approval a device’s QR opens back whole (#3039)', () => {
    const casa = '/casas/casa-do-bruno?aparelho='
    const device = '3f2a9c0d1e4b5a68'
    for (const page of [
      `${casa}${device}&aprovar=ADM-0123ABCDEF#tvs`,
      `${casa}${device}&aprovar=EU-0123ABCDEF&perfil=iara#tvs`,
      // A value of digits alone may come quoted.
      `${casa}%221234567890123456%22&aprovar=ADM-0123ABCDEF#tvs`,
    ])
      expect(loginBack(page)).toBe(page)
    for (const other of [
      `${casa}${device}&aprovar=ADM-0123ABCDEF`,
      `${casa}${device}&aprovar=//evil.example#tvs`,
      `${casa}${device}&aprovar=ADM-0123ABCDEF&voltar=/x#tvs`,
    ])
      expect(loginBack(other)).toBeUndefined()
  })

  it('takes Explorar back with its filters (#2061)', () => {
    const filtered = galleryHref({ genero: 'Horror', q: 'o iluminado' })
    expect(loginBack('/explorar')).toBe('/explorar')
    expect(loginBack(filtered)).toBe(filtered)
    for (const other of [
      '/explorar/x',
      '/explorar?',
      '/explorar?a=b#x',
      '/explorar?a=<b>',
      '/explorarx',
      '//evil.example/explorar',
    ])
      expect(loginBack(other)).toBeUndefined()
  })

  it('takes a studio, a country or a language back with its filters (#3808)', () => {
    for (const page of [
      '/estudio/tmdb-company-601?genero=Drama',
      '/pais/Q155?visto=nao&ordem=votos',
      '/idioma/Q5146?genero=Drama%2CComedy',
    ])
      expect(loginBack(page)).toBe(page)
    for (const other of [
      '/pais/Q155?',
      '/pais/Q155?a=b#x',
      '/pais/Q155?a=<b>',
      '/pais/Q155/x?a=b',
      '//evil.example/pais/Q155?a=b',
    ])
      expect(loginBack(other)).toBeUndefined()
  })

  it('takes Hoje back, bare (#2063)', () => {
    expect(loginBack('/')).toBe('/')
    for (const other of ['/?a=b', '/#membros', '//', '/ '])
      expect(loginBack(other)).toBeUndefined()
  })

  it('writes the way back into Entrar and into the login', () => {
    expect(signInPath('/filme/tt1')).toBe('/entrar?voltar=%2Ffilme%2Ftt1')
    expect(googleLoginPath('/filme/tt1')).toBe(
      '/auth/google?voltar=%2Ffilme%2Ftt1',
    )
    expect(googleLoginPath()).toBe('/auth/google')
  })

  // Meu gosto's search params of "Restaurar de um pacote" (#642): only a
  // token, "feito" and a known refusal come through.

  const TOKEN = '6f1c2d3e-4a5b-4c6d-8e7f-901234567890'

  describe('restoreSearch', () => {
    it('keeps a preview token, the done mark and a known refusal', () => {
      expect(
        restoreSearch({
          restaurar: TOKEN,
          restauro: 'feito',
          'restauro-erro': 'expirou',
        }),
      ).toEqual({
        restaurar: TOKEN,
        restauro: 'feito',
        'restauro-erro': 'expirou',
      })
    })

    it('drops what a link could make up', () => {
      expect(
        restoreSearch({
          restaurar: '../../etc',
          restauro: 'sim',
          'restauro-erro': 'outro',
        }),
      ).toEqual({
        restaurar: undefined,
        restauro: undefined,
        'restauro-erro': undefined,
      })
      expect(restoreSearch({ restaurar: 42 })).toEqual({
        restaurar: undefined,
        restauro: undefined,
        'restauro-erro': undefined,
      })
    })
  })

  {
    // The Galeria's offer types and year shortcuts in the address (#1177):
    // `oferta` only beside a service, in one order, and never the default;
    // `ano` one of two; each becomes the engine's request.

    describe('oferta', () => {
      it('reads a comma list or a form’s repeated field, in the address’s order', () => {
        expect(
          gallerySearch({ servico: '8', oferta: 'compra,aluguel' }),
        ).toEqual({
          servico: 8,
          oferta: 'aluguel,compra',
        })
        expect(
          gallerySearch({ servico: '8', oferta: ['gratis', 'aluguel', 'x'] }),
        ).toEqual({
          servico: 8,
          oferta: 'gratis,aluguel',
        })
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
        expect(
          gallerySearch({ 'sem-servico': '8', oferta: 'aluguel' }),
        ).toEqual({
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

    describe('Ano (#3175)', () => {
      it('takes an old link’s year, and reads with the decades as one set', () => {
        const search = gallerySearch({ ano: 'este', decada: '1990' })
        expect(browseRequestOf(search, 'bruno').include).toEqual({
          decades: [1990],
          releaseYears: ['this'],
        })
        expect(
          browseRequestOf({ 'sem-decada': 'passado,2010' }, 'bruno').exclude,
        ).toEqual({ decades: [2010], releaseYears: ['last'] })
        expect(filtersOn(search)).toBe(2)
        expect(galleryHref(search)).toBe('/explorar?decada=1990%2Ceste')
      })
    })

    describe('the second tap of the votes, the Classificação and Na minha lista (#3175)', () => {
      const search = gallerySearch({
        'sem-votos': '10000',
        'sem-classificacao': '12',
        'sem-lista': 'sim',
      })

      it('asks the engine for the other side, about the Pessoa who looks', () => {
        expect(browseRequestOf(search, 'bruno')).toEqual({
          kind: 'all',
          belowVotes: 10000,
          aboveAgeRating: '12',
          notOnWatchlist: true,
          person: 'bruno',
          sort: 'votes',
        })
        expect(filtersOn(search)).toBe(3)
      })

      it('leaves her list out for a visitor', () => {
        expect(browseRequestOf(search, null)).toEqual({
          kind: 'all',
          belowVotes: 10000,
          aboveAgeRating: '12',
          sort: 'votes',
        })
      })
    })
  }

  {
    // The Galeria's address (#556): every filter lives in the query, so a
    // filtered Galeria is a link; what the query says becomes the engine's
    // request, and the links of the page rebuild the query.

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
          kind: 'all',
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
        expect(browseRequestOf({}, 'bruno')).toEqual({
          kind: 'all',
          sort: 'votes',
        })
        expect(
          browseRequestOf({ visto: 'sim', ordem: 'nota' }, 'iara'),
        ).toEqual({
          kind: 'all',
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
        expect(browseRequestOf({ ordem: 'prevista' }, 'iara').person).toBe(
          'iara',
        )
        expect(gallerySearch({ ordem: 'curtos' })).toEqual({ ordem: 'curtos' })
      })
    })

    describe('below a Nota and without the Top 250 (#3173)', () => {
      it('asks the engine for the upper bound and for the others', () => {
        expect(
          browseRequestOf({ 'sem-nota': 7, 'sem-maior_nota': 'sim' }, null),
        ).toMatchObject({ belowRating: 7, notTopRated: true })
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

      it('takes the people and the studios only TMDB has, each kind in its own field (#3820)', () => {
        const search = gallerySearch({
          com: 'tmdb-person-7,tmdb-company-8',
          estudio: 'tmdb-company-8,tmdb-person-7',
        })
        expect(browseRequestOf(search, 'bruno')).toMatchObject({
          include: { people: ['tmdb-person-7'], studios: ['tmdb-company-8'] },
        })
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
          gallerySearch(
            defaultParseSearch('?classificacao=10&genero=Animation'),
          ),
        ).toEqual({
          genero: 'Animation',
          classificacao: 10,
        })
      })

      it('asks the engine for the badge, counts as a filter and goes into the link', () => {
        expect(browseRequestOf({ classificacao: 12 }, 'bruno')).toEqual({
          kind: 'all',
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
        expect(filtersOn({ genero: 'Drama', visto: 'nao', ordem: 'ano' })).toBe(
          2,
        )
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
        expect(
          browseRequestOf({ clima: 'assustador,pra rir' }, 'bruno'),
        ).toEqual({
          kind: 'all',
          include: { moods: ['assustador', 'pra rir'] },
          sort: 'votes',
        })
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
        expect(galleryHref(search)).toBe(
          '/explorar?genero=Drama&servico=8%2C337',
        )
        expect(filtersOn(search)).toBe(3)
      })
    })

    describe('Filmes, Séries and Anime (#531, #2713, #3172)', () => {
      it('asks the engine for the kinds included and excluded, first in the link and never counted as filters', () => {
        const search = gallerySearch({
          tipo: 'serie',
          'sem-tipo': 'anime',
          genero: 'Drama',
        })
        expect(browseRequestOf(search, 'ygor')).toEqual({
          kind: 'all',
          include: { kinds: ['show'], genres: ['Drama'] },
          exclude: { kinds: ['anime'] },
          sort: 'votes',
        })
        expect(browseRequestOf({ tipo: 'filme' }, 'ygor').include).toEqual({
          kinds: ['film'],
        })
        expect(galleryHref(search)).toBe(
          '/explorar?tipo=serie&sem-tipo=anime&genero=Drama',
        )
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
          gallerySearch({
            curadoria: 'x',
            premio: 'Q1-outro',
            maior_nota: 'x',
          }),
        ).toEqual({})
      })

      it('asks the engine for them and writes them back in the link', () => {
        const won = gallerySearch({ premio: 'Q179808', maior_nota: 'sim' })
        const nominated = gallerySearch({
          premio: 'Q179808-indicado',
          curadoria: 'Q42369',
        })

        expect(browseRequestOf(won, 'ygor')).toMatchObject({
          requiredAwards: ['Q179808'],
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
        expect(
          browseRequestOf(
            gallerySearch({
              premio: 'Q179808,Q102427,Q209459',
              curadoria: 'Q1204187,Q42369',
            }),
            'ygor',
          ),
        ).toMatchObject({
          requiredAwards: ['Q179808', 'Q102427'],
          requiredCuratedList: 'Q1204187',
          include: { awards: ['Q209459'], curatedLists: ['Q42369'] },
        })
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
          kind: 'all',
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
        expect(
          gallerySearch({ genero: 'Drama', 'sem-genero': 'Drama' }),
        ).toEqual({
          'sem-genero': 'Drama',
        })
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
      expect(galleryHref(search)).toBe(
        '/explorar?lista_id=a1b2c3d4e5&visto=nao',
      )
      expect(browseRequestOf(search, 'ana')).toEqual({
        kind: 'all',
        person: 'ana',
        filmList: 'a1b2c3d4e5',
        seen: 'unseen',
        sort: 'votes',
      })
      expect(gallerySearch({ lista_id: 'bad' })).toEqual({})
    })
  }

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
          sessionLinkHome({
            sessao: 's',
            chave: undefined,
            presente: undefined,
          }),
        ).toBeNull()
        expect(
          sessionLinkHome({
            sessao: undefined,
            chave: 'k',
            presente: undefined,
          }),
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

  // Which tab the bar marks for a page (#348).

  describe('tabPath', () => {
    it('marks Pessoas on another Pessoa’s queue, Meu gosto on her own', () => {
      expect(tabPath(QUEUE_PATH, { de: 'olga' }, 'bruno')).toBe('/pessoas')
      expect(tabPath(QUEUE_PATH, { de: 'bruno' }, 'bruno')).toBe(QUEUE_PATH)
      expect(tabPath(QUEUE_PATH, {}, 'bruno')).toBe(QUEUE_PATH)
      // Only the queue reads `de`.
      expect(tabPath('/meu-gosto/notas', { de: 'olga' }, 'bruno')).toBe(
        '/meu-gosto/notas',
      )
    })
  })

  {
    // A child's age (#1116): the forms' "por causa de" box (on, off, or a
    // pick in Mais opções over it), the page's `nascimento`, and the rating
    // mode starting at her ClassInd.

    const form = (fields: ReadonlyArray<readonly [string, string]>) => {
      const data = new FormData()
      for (const [name, value] of fields) data.append(name, value)
      return data
    }

    const BASIC = [
      ['presentes', 'bruno'],
      ['presentes', 'teo'],
      ['regra', 'padrao'],
    ] as const

    const childAsked = (fields: ReadonlyArray<readonly [string, string]>) => {
      const parsed = parseSessionRequest(form([...BASIC, ...fields]))
      return 'ok' in parsed ? parsed.ok.child : parsed
    }

    it('Com fulano takes a person only TMDB has, and never a studio (#3820)', () => {
      const asked = (com: string) =>
        parseSessionRequest(form([...BASIC, ['com', com]]))

      expect(asked('tmdb-person-7')).toMatchObject({
        ok: { withPeople: ['tmdb-person-7'] },
      })
      expect(asked('tmdb-company-8')).toEqual({ refused: 'com' })
    })

    describe('the "por causa de" box', () => {
      it('checked asks her age; unchecked turns the Restrição off', () => {
        expect(
          childAsked([
            [PRESENT_CHILD_SHOWN, 'sim'],
            [PRESENT_CHILD, '9'],
          ]),
        ).toBe(9)
        expect(childAsked([[PRESENT_CHILD_SHOWN, 'sim']])).toBe(false)
      })

      it('without the box the form says nothing: the engine decides', () => {
        expect(childAsked([])).toBeUndefined()
      })

      it('an age picked in Mais opções wins over the box', () => {
        expect(
          childAsked([
            [PRESENT_CHILD_SHOWN, 'sim'],
            [PRESENT_CHILD, '9'],
            ['crianca', '12'],
          ]),
        ).toBe(12)
      })

      it('the edit form reads it the same', () => {
        const parsed = parseSessionEdit(
          form([
            ['presentes-campo', 'sim'],
            ['presentes', 'teo'],
            [PRESENT_CHILD_SHOWN, 'sim'],
          ]),
        )
        expect('ok' in parsed && parsed.ok.child).toBe(false)
      })

      it('a form coming back keeps the box, not a pick', () => {
        const shown = [PRESENT_CHILD_SHOWN, 'sim'] as const
        expect(
          draftOf(form([shown, [PRESENT_CHILD, '9']])).child,
        ).toBeUndefined()
        expect(draftOf(form([shown])).child).toBe(false)
        expect(
          draftOf(form([shown, [PRESENT_CHILD, '9'], ['crianca', '12']])).child,
        ).toBe(12)
      })
    })

    describe('a child Programa’s age (#1276)', () => {
      const shown = [PRESENT_CHILD_SHOWN, 'sim'] as const
      it('starts on the box’s age, not the Programa’s L', () => {
        expect(presetChildAge(form([shown, [PRESENT_CHILD, '9']]), 0)).toBe(9)
      })
      it('keeps an age the Dono picked on the chips', () => {
        expect(
          presetChildAge(
            form([shown, [PRESENT_CHILD, '9'], ['crianca', '12']]),
            0,
          ),
        ).toBe(12)
      })
      it('is the Programa’s with no child marked, or the box off', () => {
        expect(presetChildAge(form([]), 0)).toBe(0)
        expect(presetChildAge(form([shown]), 0)).toBe(0)
      })
    })

    describe('nascimento', () => {
      it('reads the year, or `tirar`', () => {
        expect(parseAction({ action: 'nascimento', year: '2016' })).toEqual({
          kind: 'birthYear',
          birthYear: 2016,
        })
        expect(parseAction({ action: 'nascimento', remove: 'sim' })).toEqual({
          kind: 'birthYear',
          birthYear: null,
        })
        expect(parseAction({ action: 'nascimento', year: '16' })).toBeNull()
      })
    })

    describe('the rating mode of a child', () => {
      it('starts at the highest ClassInd at or under her age', () => {
        expect([0, 9, 10, 11, 12, 15, 17].map(badgeForAge)).toEqual([
          'L',
          'L',
          10,
          10,
          12,
          14,
          16,
        ])
        expect(ratingModeFor('teo', 9)).toBe(
          '/explorar?avaliar=1&classificacao=L&pessoa=teo',
        )
        expect(ratingModeFor('iara')).toBe('/explorar?avaliar=1&pessoa=iara')
      })
    })

    it('reads validated filter lists like the corresponding session controls', () => {
      const filters = {
        crianca: ['9'],
        'so-tags': ['space', 'time'],
        'sem-ja-visto-campo': ['sim'],
        genero: ['Drama', 'Comedy'],
      }
      const controls = form(
        Object.entries(filters).flatMap(([name, values]) =>
          values.map((value) => [name, value] as const),
        ),
      )
      expect(parseRestrictions(filters)).toEqual(parseRestrictions(controls))
      expect(parseRestrictions(filters)).toMatchObject({
        ok: { child: 9, unseen: false, onlyTags: ['space', 'time'] },
      })
      expect(parseRestrictions({ crianca: ['18'] })).toEqual({
        refused: 'crianca',
      })
    })
  }

  {
    // The Pessoas list's query: the refusals and the one notice it reads.

    it('knows its refusals and its one notice', () => {
      expect(isPeopleRefusal('pessoa')).toBe(true)
      expect(isPeopleRefusal('baixar')).toBe(true)
      expect(isPeopleRefusal('outra')).toBe(false)
      expect(isPeopleNotice('removida')).toBe(true)
      expect(isPeopleNotice('gravado')).toBe(false)
    })
  }

  {
    // Where a Pessoa page's post comes back to (#273) and what its query keeps:
    // the ficha that posted, the refused field, the notice and the refusal.

    const form = (fields: Record<string, string>) => {
      const data = new FormData()
      for (const [name, value] of Object.entries(fields)) data.set(name, value)
      return personActionInput.read(data)
    }

    describe('spotOf', () => {
      it.each([
        [{ acao: 'declarar' }, 'declarados'],
        [{ acao: 'ajustar', elo: 'director' }, undefined],
        [{ acao: 'remover', tipo: 'seen' }, 'vistos'],
        [{ acao: 'remover', tipo: 'report' }, 'relatos'],
        [{ acao: 'remover' }, 'vetos'],
        [{ acao: 'remover-pessoa' }, 'remover-pessoa'],
        [{ acao: 'favoritos' }, 'favoritos'],
        [{ acao: 'outra' }, undefined],
        [{}, undefined],
      ])('sends %o back to %s', (fields, spot) => {
        expect(spotOf(form(fields))).toBe(spot)
      })
    })

    describe('the refused field in the query', () => {
      it('reads back what it wrote', () => {
        const param = problemParam({ field: 'alvo', problem: 'target' })
        expect(param).toBe('alvo:target')
        expect(readProblemParam(param)).toEqual({
          field: 'alvo',
          problem: 'target',
        })
      })

      it.each([undefined, 3, 'alvo', 'alvo:outro', 'Alvo:target', ':target'])(
        'takes %o for no field',
        (value) => {
          expect(readProblemParam(value)).toBeUndefined()
        },
      )
    })

    describe('personSearch', () => {
      it('keeps what the last form did, where and which field', () => {
        expect(
          personSearch({
            feito: 'gravado',
            erro: 'pedido',
            em: 'declarados',
            campo: 'texto:required',
          }),
        ).toEqual({
          feito: 'gravado',
          erro: 'pedido',
          em: 'declarados',
          campo: 'texto:required',
        })
      })

      it('drops what it does not know', () => {
        expect(
          personSearch({
            feito: 'x',
            erro: 'y',
            em: 'Vetos!',
            campo: 'texto:z',
          }),
        ).toEqual({
          feito: undefined,
          erro: undefined,
          em: undefined,
          campo: undefined,
        })
        expect(personSearch({ em: 7 }).em).toBeUndefined()
      })
    })

    describe('Favoritos (#660)', () => {
      it('reads the whole list in its new order', () => {
        expect(
          parseAction(
            form({
              acao: 'favoritos',
              filmes: 'tt9000103,tt9000101,tt9000102',
            }),
          ),
        ).toEqual({
          kind: 'favorites',
          films: ['tt9000103', 'tt9000101', 'tt9000102'],
        })
      })

      it('reads an empty list as none', () => {
        expect(parseAction(form({ acao: 'favoritos', filmes: '' }))).toEqual({
          kind: 'favorites',
          films: [],
        })
      })

      it.each<Record<string, string>>([
        { filmes: 'tt1,tt2,tt3,tt4,tt5' },
        { filmes: 'tt1,Q2' },
      ])('refuses %o', (fields) => {
        expect(parseAction(form({ acao: 'favoritos', ...fields }))).toBeNull()
      })
    })

    describe('formProblem, field by field', () => {
      it.each<[Record<string, string>, unknown]>([
        [{ acao: 'renomear' }, { field: 'nome', problem: 'required' }],
        [{ acao: 'renomear', nome: 'Iara' }, null],
        [{ acao: 'nascimento' }, { field: 'ano', problem: 'required' }],
        [{ acao: 'nascimento', ano: '2016' }, null],
        [{ acao: 'nascimento', tirar: 'sim' }, null],
        [{ acao: 'favoritos' }, null],
        [{ acao: 'responder' }, { field: 'texto', problem: 'required' }],
        [{ acao: 'dar-acesso' }, { field: 'email', problem: 'required' }],
        [
          { acao: 'editar', tipo: 'seen', nota: '11/10' },
          { field: 'nota', problem: 'rating' },
        ],
        [{ acao: 'editar', tipo: 'seen', nota: '8/10' }, null],
        [{ acao: 'editar', tipo: 'seen' }, null],
        [
          { acao: 'declarar', filme_busca: 'cais' },
          { field: 'filme', problem: 'unpicked' },
        ],
        [
          { acao: 'vetar', alvo_busca: 'terror' },
          { field: 'alvo', problem: 'unpicked' },
        ],
        [{ acao: 'outra' }, null],
      ])('%o: %o', (fields, problem) => {
        expect(formProblem(form(fields))).toEqual(problem)
      })
    })

    describe('nameSearch', () => {
      it('keeps what the Guia’s name form did, and nothing else', () => {
        expect(nameSearch({ em: 'vetos', feito: 'gravado' })).toEqual({})
        expect(nameSearch({ em: 'nome', feito: 'gravado', erro: 'x' })).toEqual(
          {
            em: 'nome',
            feito: 'gravado',
            erro: undefined,
            campo: undefined,
          },
        )
      })

      it('keeps an item’s fato_id and drops anything else', () => {
        const search = personSearch({ item: 'vetos:3f2a' })
        expect(search.item).toBe('vetos:3f2a')
        expect(personSearch({ item: 'a b' }).item).toBeUndefined()
      })
    })
  }

  // The Lançamentos' address (#1543): the order and the filters, read from
  // the query, written back and turned into `releases`' request.

  describe('releasesSearch', () => {
    it('keeps each filter, and drops a value that is no filter’s', () => {
      expect(
        releasesSearch({
          ordem: 'nota',
          genero: 'Drama, Ação,Drama',
          onde: 'cinema,8,streaming',
          lista: 'sim',
          visto: 'nao',
          prevista: '7',
        }),
      ).toEqual({
        ordem: 'nota',
        genero: 'Drama,Ação',
        onde: 'cinema,8',
        lista: 'sim',
        visto: 'nao',
        prevista: 7,
      })
      expect(
        releasesSearch({ ordem: 'votos', onde: 8, prevista: 9, visto: 'x' }),
      ).toEqual({ onde: '8' })
      // Popularity is the bare address (#1971); the date has its own.
      expect(releasesSearch({ ordem: 'data' })).toEqual({ ordem: 'data' })
    })
  })

  describe('the Lançamentos for a visitor (#2062)', () => {
    it('keep the genres and the order by date, and drop what reads a Pessoa', () => {
      const asked = releasesSearch({
        genero: 'Drama',
        ordem: 'nota',
        onde: 'cinema',
        lista: 'sim',
        visto: 'nao',
        prevista: 8,
      })
      expect(releasesAskForAPessoa(asked)).toBe(true)
      expect(visitorReleasesSearch(asked)).toEqual({
        genero: 'Drama',
        onde: 'cinema',
      })
      const plain = { genero: 'Drama', ordem: 'data' } as const
      expect(releasesAskForAPessoa(plain)).toBe(false)
      expect(visitorReleasesSearch(plain)).toEqual(plain)
      // Nos cinemas alone is hers (the "Ver todos" of her Hoje's row); a
      // service is a Casa's, and asks TMDB of each film.
      const cinema = releasesSearch({ onde: 'cinema' })
      expect(releasesAskForAPessoa(cinema)).toBe(false)
      expect(visitorReleasesSearch(cinema)).toEqual(cinema)
      const services = releasesSearch({ onde: 'cinema,8' })
      expect(releasesAskForAPessoa(services)).toBe(true)
      expect(visitorReleasesSearch(services)).toEqual({ onde: 'cinema' })
      expect(visitorReleasesSearch(releasesSearch({ onde: '8' }))).toEqual({})
    })

    it('take the Lançamentos back after Entrar, with the query', () => {
      const filtered = releasesHref({ genero: 'Drama,Comédia', ordem: 'data' })
      expect(loginBack('/lancamentos')).toBe('/lancamentos')
      expect(loginBack(filtered)).toBe(filtered)
      for (const other of [
        '/lancamentos/x',
        '/lancamentosx',
        '/lancamentos?a=<b>',
      ])
        expect(loginBack(other)).toBeUndefined()
    })
  })

  describe('releasesHref and releasesRequestOf', () => {
    it('write the address in a fixed order, and the engine’s request', () => {
      const search = releasesSearch({ visto: 'sim', onde: 'cinema,8' })

      expect(releasesHref({})).toBe('/explorar?destaque=lancamentos')
      expect(releasesHref(search)).toBe(
        '/explorar?destaque=lancamentos&onde=cinema%2C8&visto=sim',
      )
      // The kinds, as Explorar's (#4084).
      const kinds = releasesSearch({
        tipo: 'serie,outro',
        'sem-tipo': ['anime'],
      })
      expect(releasesHref(kinds)).toBe(
        '/explorar?destaque=lancamentos&tipo=serie&sem-tipo=anime',
      )
      expect(releasesRequestOf(kinds)).toEqual({
        sort: 'popularity',
        kinds: { include: ['show'], exclude: ['anime'] },
      })
      expect(releasesAskForAPessoa(kinds)).toBe(false)
      expect(visitorReleasesSearch(kinds)).toEqual(kinds)
      expect(releasesHref({ ordem: 'data' })).toBe(
        '/explorar?destaque=lancamentos&ordem=data',
      )
      expect(releasesRequestOf({ ordem: 'data' })).toEqual({ sort: 'date' })
      expect(releasesRequestOf(search)).toEqual({
        sort: 'popularity',
        where: ['cinema', 8],
        seen: 'seen',
      })
      expect(
        releasesRequestOf({ ordem: 'nota', lista: 'sim', prevista: 8 }),
      ).toEqual({
        sort: 'predicted',
        onWatchlist: true,
        minPredicted: 8,
      })
    })
  })
})

describe('profile', () => {
  describe('the Perfil query', () => {
    it('keeps only a page from 1, else the first', () => {
      expect(profilePageNumber('3')).toBe(3)
      for (const value of ['0', '-1', '1.5', 'x', undefined])
        expect(profilePageNumber(value)).toBe(1)
    })

    it('keeps only a notice the switch says', () => {
      expect(profileNotice('fechado')).toBe('fechado')
      expect(profileNotice('aberto')).toBe('aberto')
      expect(profileNotice('outro')).toBeUndefined()
      expect(profileNotice(3)).toBeUndefined()
    })
  })

  {
    // the group Estatísticas address (#623):
    it('reads each slug once, in order, from `?p=`', () => {
      expect(groupSlugs('bruno, iara,,bruno')).toEqual(['bruno', 'iara'])
      expect(groupSlugs(undefined)).toEqual([])
      expect(groupSlugs(['bruno'])).toEqual([])
    })

    it('writes the slugs back as the page reads them', () => {
      const path = groupStatsPath(['bruno', 'iara'])
      expect(path).toBe('/estatisticas/grupo?p=bruno,iara')
      expect(groupStatsPath(['bruno', 'iara'], 1901)).toBe(
        '/estatisticas/grupo?p=bruno,iara&ano=1901',
      )
      expect(
        groupSlugs(new URL(path, 'https://x').searchParams.get('p')),
      ).toEqual(['bruno', 'iara'])
    })
  }

  {
    // What the Estatísticas' and the Retrospectiva's server functions take
    // (#620–#629, map #586): a slug, a year of four digits, a kind, a Casa or
    // a group; anything else is refused before the engine.

    it('reads the kind in the address, the films unless it names another', () => {
      expect(searchKind('series')).toBe('shows')
      expect(searchKind('tudo')).toBe('all')
      expect(searchKind('filmes')).toBe('films')
      expect(searchKind(undefined)).toBe('all')
      expect(kindSearch('series')).toBe('series')
      expect(kindSearch(undefined)).toBeUndefined()
    })

    it('counts everything unless the address says, on the Retrospectiva too (#3193, #3321)', () => {
      expect(searchKind(undefined)).toBe('all')
      expect(searchKind('novela')).toBe('all')
      expect(kindSearch('tudo')).toBeUndefined()
      expect(kindSearch('filmes')).toBe('filmes')
      expect(statsPath('bruno', 2025)).toBe(
        '/pessoas/bruno/estatisticas?ano=2025',
      )
      expect(statsPath('bruno', null, 'anime')).toBe(
        '/pessoas/bruno/estatisticas?tipo=anime',
      )
      expect(yearInReviewPath('bruno', 2025)).toBe(
        '/pessoas/bruno/retrospectiva/2025',
      )
      expect(yearInReviewPath('bruno', 2025, 'films')).toBe(
        '/pessoas/bruno/retrospectiva/2025?tipo=filmes',
      )
      expect(publicYearInReviewPath('ana', 2025, 'anime')).toBe(
        '/u/ana/retrospectiva/2025?tipo=anime',
      )
      // Each kind's image has an address of its own (#3324), so no cache
      // gives one for another; everything keeps the one it had.
      expect(publicYearInReviewImagePath('ana', 2025, 'og')).toBe(
        '/u/ana/retrospectiva/2025/imagem.png',
      )
      expect(publicYearInReviewImagePath('ana', 2025, 'og', 'shows')).toBe(
        '/u/ana/retrospectiva/2025/imagem.png?tipo=series',
      )
      expect(publicYearInReviewImagePath('ana', 2025, 'story')).toBe(
        '/u/ana/retrospectiva/2025/imagem.png?formato=story',
      )
      expect(publicYearInReviewImagePath('ana', 2025, 'story', 'films')).toBe(
        '/u/ana/retrospectiva/2025/imagem.png?formato=story&tipo=filmes',
      )
      expect(titlesPage({ of: 'month:11', offset: 12 })).toEqual({
        of: 'month:11',
        offset: 12,
      })
      expect(() => titlesPage({ of: 3 })).toThrow('value required')
    })

    it('asks for a list, the most seen first unless said (#3194)', () => {
      expect(entriesPage({ of: 'directors' })).toEqual({
        of: 'directors',
        order: 'watched',
        offset: 0,
      })
      expect(entriesPage({ of: 'genres', order: 'rated', offset: 60 })).toEqual(
        { of: 'genres', order: 'rated', offset: 60 },
      )
      expect(() => entriesPage({ of: 'x'.repeat(200) })).toThrow(
        'list required',
      )
    })

    it('opens what a list of the Estatísticas has in the Galeria (#3194)', () => {
      const hers = { own: true, kind: 'all' } as const
      const other = { own: false, kind: 'all' } as const
      expect(galleryOf('directors/Q1', hers)).toEqual({ com: 'Q1' })
      expect(galleryOf('creators/Q1', hers)).toEqual({
        tipo: 'serie',
        com: 'Q1',
      })
      expect(galleryOf('genres/Drama', { own: true, kind: 'shows' })).toEqual({
        tipo: 'serie',
        genero: 'Drama',
      })
      expect(galleryOf('decade:1990', hers)).toEqual({ decada: 1990 })
      expect(galleryOf('awards/Q2/left', hers)).toEqual({
        premio: 'Q2',
        visto: 'nao',
      })
      expect(galleryOf('awards/Q2/left', other)).toEqual({ premio: 'Q2' })
      expect(galleryOf('lists/top-rated/seen', hers)).toEqual({
        maior_nota: 'sim',
      })
      expect(galleryOf('filmLists/watchlist/seen', hers)).toEqual({
        lista: 'sim',
      })
      expect(galleryOf('filmLists/watchlist/seen', other)).toBeNull()
      expect(galleryOf('month:11', hers)).toBeNull()
    })

    it('takes her slug, the year tab, or all time, and the kind', () => {
      expect(statsAddress({ person: 'bruno', year: '2025' })).toEqual({
        person: 'bruno',
        year: 2025,
        kind: 'all',
      })
      expect(statsAddress({ person: 'bruno', kind: 'shows' })).toEqual({
        person: 'bruno',
        year: null,
        kind: 'shows',
      })
      expect(statsAddress({ person: 'bruno', kind: 'tudo' })).toMatchObject({
        kind: 'all',
      })
      expect(() => statsAddress(undefined)).toThrow('slug required')
      expect(pairOfSlugs({ a: 'bruno', b: 'iara' })).toEqual({
        a: 'bruno',
        b: 'iara',
      })
      expect(() => pairOfSlugs(null)).toThrow('slug required')
    })

    it('takes a year of four digits in the Retrospectiva’s path', () => {
      expect(pathYear('2025')).toBe(2025)
      expect(pathYear('25')).toBeNull()
      expect(pathYear('tudo')).toBeNull()
      expect(reviewAddress({ person: 'bruno', year: 2025 })).toEqual({
        person: 'bruno',
        year: 2025,
        kind: 'all',
      })
      expect(
        reviewAddress({ person: 'bruno', year: 2025, kind: 'shows' }).kind,
      ).toBe('shows')
      expect(() => reviewAddress({ person: 'bruno', year: '2025' })).toThrow(
        'year required',
      )
      expect(() => reviewAddress(undefined)).toThrow('year required')
    })

    it('takes a Casa or a group for the Retrospectiva of many', () => {
      expect(groupReview({ household: 'casa-do-bruno', year: 2025 })).toEqual({
        who: { household: 'casa-do-bruno' },
        year: 2025,
      })
      expect(groupReview({ people: ['bruno', 'iara'], year: 2025 })).toEqual({
        who: { people: ['bruno', 'iara'] },
        year: 2025,
      })
      expect(
        groupReview({ household: '', people: ['bruno'], year: 2025 }),
      ).toEqual({ who: { people: ['bruno'] }, year: 2025 })
      expect(() => groupReview({ people: [3], year: 2025 })).toThrow(
        'household or people required',
      )
      expect(() => groupReview({ household: 'casa', year: 20.5 })).toThrow(
        'year required',
      )
      expect(() => groupReview(null)).toThrow('year required')
    })

    it('takes the group’s slugs as a list of text', () => {
      expect(slugList(['bruno', 'iara'])).toEqual(['bruno', 'iara'])
      expect(() => slugList('bruno')).toThrow('slugs required')
      expect(() => slugList(['bruno', 1])).toThrow('slugs required')
    })

    it('takes her handle and a year on the Perfil', () => {
      expect(publicStatsAddress({ handle: 'ana', year: 2024 })).toEqual({
        handle: 'ana',
        year: 2024,
        kind: 'all',
      })
      expect(publicStatsAddress({ handle: 'ana' })).toEqual({
        handle: 'ana',
        year: null,
        kind: 'all',
      })
      expect(() => publicStatsAddress(undefined)).toThrow('slug required')
      expect(publicReviewAddress({ handle: 'ana', year: 2024 })).toEqual({
        handle: 'ana',
        year: 2024,
        kind: 'all',
      })
      expect(() => publicReviewAddress({ handle: 'ana' })).toThrow(
        'year required',
      )
      expect(() => publicReviewAddress(undefined)).toThrow('year required')
    })
  }

  {
    // The year tab of the Estatísticas in the address (#621).

    // searchYear:
    it('reads a year of four digits, as text or as the number the router parsed', () => {
      expect(searchYear('2025')).toBe(2025)
      expect(searchYear(2024)).toBe(2024)
    })

    it('is all time for anything else', () => {
      for (const value of [undefined, '', 'tudo', '25', '20251', 2025.5, null])
        expect(searchYear(value)).toBeNull()
    })
  }
})

it('the pages the app also leads to are the same ones here', () => {
  expect(castPath({ film: 'tt9000101' })).toBe(CAST_PAGE + '?titulo=tt9000101')
  expect(tvGuidePath()).toBe(TV_GUIDE_PATH)
})

it('keeps calendar links public and discards impossible dates and list-only filters', () => {
  const week = releasesSearch({
    vista: 'semana',
    data: '2026-11-16',
    tipo: 'serie',
    todas: 'sim',
    lista: 'sim',
  })
  expect(releasesHref(visitorReleasesSearch(week))).toBe(
    '/explorar?destaque=lancamentos&vista=semana&data=2026-11-16&todas=sim&tipo=serie',
  )
  expect(
    releasesSearch({ vista: 'temporada', data: '2026-02-30', todas: 'sim' }),
  ).toEqual({ vista: 'temporada' })
})

it('episode notices only link to a season and episode when matched', () => {
  expect(episodeNoticePath('tt2560140', null, null)).toBe('/serie/tt2560140')
  expect(episodeNoticePath('tt2560140', 3, 'tt9000001')).toBe(
    '/serie/tt2560140?temporada=3#tt9000001',
  )
})

it('a TMDB-only week returns to the original list URL', () => {
  for (const list of [
    {},
    { tipo: 'serie' },
    { tipo: 'anime' },
    { tipo: 'filme,anime' },
    { 'sem-tipo': 'anime' },
  ]) {
    const href = releasesHref(releaseViews(list).week)
    const week = releasesSearch(
      Object.fromEntries(new URL(href, 'https://example.org').searchParams),
    )
    expect(week.vista).toBe('semana')
    const shown = calendarSearch(week, false)
    expect(releasesHref(releaseViews(shown).list)).toBe(releasesHref(list))
  }
})
