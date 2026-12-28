import type { StatsKind } from '@filmes/finder/stats-kind'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { getRouter } from '../router'
import { ownerQuery, followNotice } from '#/content/owner'
import { isRedirect } from '@tanstack/react-router'
import { Route as Export } from '#/routes/exportar/index'
import { Route as FeedbackList } from '#/routes/feedback/index'
import { Route as Feedback } from '#/routes/feedback/$sessao/index'
import { Route as Queue } from '#/routes/fila/index'
import { Route as Imports } from '#/routes/importar/index'
import { Route as PersonImportsOld } from '#/routes/importar/$pessoa/index'
import { Route as Ratings } from '#/routes/notas/index'
import { Route as Person } from '#/routes/_owner/pessoas/$pessoa/index'
import {
  Route as PersonImports,
  Route as ImportPerson,
} from '#/routes/_owner/pessoas/$pessoa/importar'
import { Route as Screen } from '#/routes/_owner/diario/index'
import { Route as OldHistory } from '#/routes/_owner/historico/index'
import { Route as Household } from '#/routes/_owner/casas/$casa'
import { Route as List } from '#/routes/_owner/casas/index'
import { Route as New } from '#/routes/_owner/casas/nova'
import { Route as ImdbDownload } from '#/routes/exportar/imdb[.]csv'
import { Route as LetterboxdDownload } from '#/routes/exportar/letterboxd[.]csv'
import { Route as Form } from '#/routes/_owner/sessoes/$sessao/contar'
import { Route as Sessions } from '#/routes/_owner/sessoes/index'
import { feedBefore } from '#/content/film-page'
import { yearReviewPreviewMeta } from '#/ui/history-preview'
import { Route as Feed } from '#/routes/_owner/feed'
import { Route as Friends } from '#/routes/_owner/amigos/index'
import { Route as Profile } from '#/routes/u/$handle/index'
import { Route as Following } from '#/routes/u/$handle/seguindo'
import { Route as Followers } from '#/routes/u/$handle/seguidores'
import { Route as Report } from '#/routes/operacoes/relatorio[.]md'
import { Route as Page } from '#/routes/_owner/operacoes'
import { Route as Home } from '#/routes/index'
import { doneOf, importsSearch } from '#/content/gallery-search'
import { Route } from '#/routes/_owner/meu-gosto/fila'
import { Route as PeopleRoutesPerson } from '#/routes/_owner/pessoas/$pessoa'
import { Route as PeopleRoutesList } from '#/routes/_owner/pessoas/index'
import { Route as PeopleRoutesScreen } from '#/routes/_owner/meu-gosto/notas'
import { Route as HouseholdReview } from '#/routes/_owner/casas/$casa/retrospectiva/$ano'
import { Route as GroupStats } from '#/routes/_owner/estatisticas/grupo'
import { Route as GroupReview } from '#/routes/_owner/estatisticas/retrospectiva/$ano'
import { Route as Stats } from '#/routes/_owner/pessoas/$pessoa/estatisticas'
import { Route as Review } from '#/routes/_owner/pessoas/$pessoa/retrospectiva/$ano'
import { Route as PublicStats } from '#/routes/u/$handle/estatisticas'
import { Route as PublicImage } from '#/routes/u/$handle/retrospectiva/$ano/imagem[.]png'
import { Route as PublicReview } from '#/routes/u/$handle/retrospectiva/$ano/index'
import { pwaRequest } from './pwa'
import { runInNewContext } from 'node:vm'
import { mutation } from '../../test/mutation'
import type {
  ErrorCode,
  ErrorReason,
  Outcome,
  RestoreReport,
} from '@filmes/engine'
import { PendingRestores, restoreAction, type RestoreSource } from './push'
import type { Owner } from './owners'

describe('router', () => {
  it('isolates the owner and preloaded data between SSR requests', () => {
    const first = getRouter().options.context.queryClient
    const next = getRouter().options.context.queryClient
    first.setQueryData(ownerQuery.queryKey, { person: 'bruno' })
    expect(next.getQueryData(ownerQuery.queryKey)).toBeUndefined()
    expect(first.getQueryData(ownerQuery.queryKey)).toEqual({ person: 'bruno' })
    first.clear()
  })
})

describe('moved-routes', () => {
  // The paths that moved in the layout pass (#219, map #218): each old page
  // redirects to where its screen lives now, keeping the query, and a
  // Pessoa's own page is Meu gosto.

  type BeforeLoad = (ctx: {
    params: Record<string, string>
    location: { searchStr: string }
    context: { owner: { person: string } }
  }) => unknown

  /** Where the route's `beforeLoad` sends the request, or null if it lets
   * the page load. */
  const target = (
    route: { options: { beforeLoad?: unknown } },
    path: { params?: Record<string, string>; search?: string } = {},
  ): string | null => {
    const beforeLoad = route.options.beforeLoad as BeforeLoad
    try {
      beforeLoad({
        params: path.params ?? {},
        location: { searchStr: path.search ?? '' },
        context: { owner: { person: 'bruno' } },
      })
    } catch (thrown) {
      if (isRedirect(thrown)) return thrown.options.href ?? null
      throw thrown
    }
    return null
  }

  describe('the moved paths', () => {
    it.each([
      ['/meu-gosto/notas?feito=3', Ratings, {}, '?feito=3'],
      ['/meu-gosto/fila', Queue, {}, ''],
      ['/amigos?pessoa=ana', Feed, {}, '?pessoa=ana'],
      ['/meu-gosto/levar', Export, {}, ''],
      ['/meu-gosto/importar', Imports, {}, ''],
      ['/pessoas/teo/importar', PersonImportsOld, { pessoa: 'teo' }, ''],
      ['/sessoes?filtro=para-contar', FeedbackList, {}, ''],
      [
        '/sessoes/2026-11-20-teo/contar',
        Feedback,
        { sessao: '2026-11-20-teo' },
        '',
      ],
    ] as const)('sends the old page to %s', (to, route, params, search) => {
      expect(target(route, { params, search })).toBe(to)
    })

    it("sends the Dono's own Pessoa page and imports to Meu gosto", () => {
      expect(
        target(Person, {
          params: { pessoa: 'bruno' },
          search: '?feito=vetado',
        }),
      ).toBe('/meu-gosto?feito=vetado')
      expect(target(Person, { params: { pessoa: 'teo' } })).toBeNull()
      expect(target(PersonImports, { params: { pessoa: 'bruno' } })).toBe(
        '/meu-gosto/importar',
      )
      expect(target(PersonImports, { params: { pessoa: 'teo' } })).toBeNull()
    })
  })
})

describe('operations-routes', () => {
  describe('the Diário routes', () => {
    // The Histórico is the Diário (#2983): its address opens `/diario`. `?filme=` was the first Diário's form, and opens
    // the film's page, where a Nota is a watch (#1743).
    it('sends /historico to the Diário, and an old /diario?filme= to the film', () => {
      const where = (
        route: typeof Screen | typeof OldHistory,
        given: object,
      ) => {
        const read = route.options.validateSearch as
          | ((given: object) => object)
          | undefined
        try {
          ;(route.options.beforeLoad as (ctx: object) => void)({
            search: read?.(given) ?? given,
          })
        } catch (thrown) {
          const answer = thrown as {
            options: { href: string; statusCode: number }
          }
          return [answer.options.href, answer.options.statusCode]
        }
        return null
      }
      expect(where(OldHistory, {})).toEqual(['/diario', 301])
      expect(where(Screen, {})).toBeNull()
      expect(where(Screen, { filme: 'tt9000101' })).toEqual([
        '/filme/tt9000101#sua-nota',
        301,
      ])
      expect(where(Screen, { filme: 'Q1' })).toBeNull()
    })
  })
  describe('the Lista da Casa routes (#502)', () => {
    it('keep the list’s notice in the Casa page’s query', () => {
      const page = Household.options.validateSearch as (s: object) => object
      expect(page({ lista: 'posto' })).toMatchObject({ lista: 'posto' })
      expect(page({ lista: 'filme' })).toMatchObject({ lista: 'filme' })
      expect(page({ lista: '<b>' })).toMatchObject({ lista: undefined })
      // The list has no search of its own any more (#938).
      expect(page({ buscar: 'jardim' })).not.toHaveProperty('buscar')
    })
  })

  type Search = (search: object) => object

  it('keep only a notice or a reason the page knows in the query', () => {
    const list = List.options.validateSearch as Search
    expect(list({ feito: 'excluida', erro: 'casa' })).toEqual({
      feito: 'excluida',
      erro: 'casa',
    })
    expect(list({ feito: 'x', erro: '<b>' })).toEqual({
      feito: undefined,
      erro: undefined,
    })
    const create = New.options.validateSearch as Search
    expect(create({ erro: 'nome-longo', nome: 'Praia' })).toEqual({
      erro: 'nome-longo',
      nome: 'Praia',
    })
    expect(create({ erro: 'x', nome: 3 })).toEqual({
      erro: undefined,
      nome: undefined,
    })
    const page = Household.options.validateSearch as Search
    expect(page({ feito: 'posta', erro: 'ultimo-dono' })).toEqual({
      feito: 'posta',
      erro: 'ultimo-dono',
    })
  })

  describe.each([
    ['IMDb', ImdbDownload, 'imdb'],
    ['Letterboxd', LetterboxdDownload, 'letterboxd'],
  ] as const)('the %s download route', (_, Download, format) => {
    it('sends a request with no Dono session to the login', async () => {
      const handlers = Download.options.server?.handlers as {
        GET: (ctx: { request: Request }) => Promise<Response>
      }
      const response = await handlers.GET({
        request: new Request(
          `http://localhost/exportar/${format}.csv?pessoa=bruno`,
        ),
      })
      expect(response.status).toBe(303)
      expect(response.headers.get('Location')).toBe('/entrar')
    })
  })

  describe('the Feedback routes', () => {
    it('keeps only a reason the page knows in the query', () => {
      const form = Form.options.validateSearch as (search: object) => object
      expect(form({ erro: 'ambiguo' })).toEqual({ erro: 'ambiguo' })
      expect(form({ erro: 'x' })).toEqual({ erro: undefined })
    })

    it('lists only the Sessions to tell about under “para contar”', () => {
      const search = Sessions.options.validateSearch as (search: object) => {
        filtro?: string
      }
      const deps = Sessions.options.loaderDeps as (opts: {
        search: { filtro?: string }
      }) => { pendingOnly: boolean }
      expect(search({ filtro: 'para-contar' })).toEqual({
        filtro: 'para-contar',
      })
      expect(search({ filtro: 'x' })).toEqual({ filtro: undefined })
      expect(deps({ search: { filtro: 'para-contar' } })).toEqual({
        pendingOnly: true,
      })
      expect(deps({ search: {} })).toEqual({ pendingOnly: false })
    })
  })

  // What the Perfil, its lists and the Feed read from the address (#599).
  describe('the search of the follow and Feed pages', () => {
    // An old `?pagina=` or `?antes=` is dropped: each list opens at its
    // first page and grows as it scrolls (#895).
    it('reads the follow notice, and drops the old page and the rest', () => {
      const profile = Profile.options.validateSearch as (s: object) => object
      expect(profile({ pagina: '2', seguir: 'seguindo' })).toEqual({
        seguir: 'seguindo',
      })
      expect(profile({ seguir: 'talvez' })).toEqual({ seguir: undefined })
      for (const route of [Followers, Following])
        expect(route.options.validateSearch).toBeUndefined()
      // Amigos keeps only the people search (#929).
      const feed = Friends.options.validateSearch as (s: object) => object
      expect(feed({ antes: 'x', pessoa: ' ana ' })).toEqual({
        pessoa: expect.any(String),
      })
      expect(feed({ antes: 'x' })).toEqual({})
    })

    it('knows its notices and page tokens', () => {
      expect(followNotice('deixou')).toBe('deixou')
      expect(followNotice(3)).toBeUndefined()
      expect(feedBefore(['a'])).toBeUndefined()
    })
  })

  describe('the Operações routes', () => {
    it('keep only the SQL, a notice or a reason the page knows', () => {
      const validate = Page.options.validateSearch as (search: object) => object
      expect(
        validate({ sql: 'SELECT 1', feito: 'avaliando', erro: 'sem-pasta' }),
      ).toEqual({
        sql: 'SELECT 1',
        feito: 'avaliando',
        erro: 'sem-pasta',
      })
      expect(validate({ sql: '  ', feito: '<b>', erro: 'x' })).toEqual({
        sql: undefined,
        feito: undefined,
        erro: undefined,
      })
      expect(validate({ sql: 3 })).toMatchObject({ sql: undefined })
    })
  })

  describe('the Operações routes, on reports and admins', () => {
    it('send a report download with no Dono session to the login', async () => {
      const { GET } = (
        Report.options.server as {
          handlers: { GET: (ctx: { request: Request }) => Promise<Response> }
        }
      ).handlers
      const response = await GET({
        request: new Request(
          'http://localhost/operacoes/relatorio.md?data=2026-11-20',
        ),
      })
      expect(response.status).toBe(303)
      expect(response.headers.get('Location')).toBe('/entrar')
    })

    it('hide the page from a Dono who is not admin', () => {
      const beforeLoad = Page.options.beforeLoad as (ctx: {
        context: { owner: { admin: boolean } }
      }) => void
      const thrown = (admin: boolean) => {
        try {
          beforeLoad({ context: { owner: { admin } } })
          return null
        } catch (error) {
          return error
        }
      }
      expect(thrown(false)).toMatchObject({ isNotFound: true })
      expect(thrown(true)).toBeNull()
    })
  })

  it('the home keeps what the last marking did in its query', () => {
    const search = Home.options.validateSearch as (search: object) => object
    expect(
      search({ serie: 'tt1', resultado: 'marcado', marcados: 'tt11' }),
    ).toEqual({
      serie: 'tt1',
      resultado: 'marcado',
      marcados: 'tt11',
    })
  })
})

describe('people-routes', () => {
  describe('the Imports routes', () => {
    it('keep only a notice, a reason or a count the page knows', () => {
      const person = ImportPerson.options.validateSearch as (
        search: object,
      ) => object
      expect(
        person({ feito: 'trakt', erro: 'arquivo', novos: 3, fora: '2' }),
      ).toEqual({
        feito: 'trakt',
        erro: 'arquivo',
        novos: 3,
        fora: 2,
      })
      expect(
        person({
          mudaram: '1',
          mudou: 'Maré Baixa~9~1',
          iguais: 2,
          lista: 'x',
        }),
      ).toEqual({
        mudaram: 1,
        mudou: 'Maré Baixa~9~1',
        iguais: 2,
      })
      expect(
        doneOf(
          importsSearch({
            feito: 'trakt',
            notas: '1',
            mudou: 'Maré Baixa~9~1',
            series: '2',
            episodios: '5',
          }),
        ),
      ).toEqual({
        notice: 'trakt',
        facts: 0,
        ratings: 1,
        seen: 0,
        changed: 0,
        changes: [{ title: 'Maré Baixa', from: 9, to: 1 }],
        repeated: 0,
        watchlist: 0,
        outside: undefined,
        shows: 2,
        episodes: 5,
      })
      // The Trakt read whose shows did not come (#515).
      expect(
        doneOf(importsSearch({ feito: 'sincronizado', semseries: '1' })),
      ).toMatchObject({
        notice: 'sincronizado',
        showsMissing: true,
      })
      expect(person({ semseries: 'x' })).toEqual({})
      // The Guia de início's source cards open their row (#1512).
      expect(person({ fonte: 'netflix' })).toEqual({ fonte: 'netflix' })
      expect(person({ fonte: 'orkut' })).toEqual({})
      expect(
        person({ feito: '<b>', erro: 'x', novos: -1, fora: 'muitos' }),
      ).toEqual({
        feito: undefined,
        erro: undefined,
        novos: undefined,
        fora: undefined,
      })
      const queue = Route.options.validateSearch as (search: object) => object
      expect(
        queue({ feito: 'reprocessado', resolvidos: 2, restam: 0 }),
      ).toEqual({
        feito: 'reprocessado',
        erro: undefined,
        resolvidos: 2,
        restam: 0,
      })
      expect(queue({ erro: 'sem-imdb', resolvidos: 1.5 })).toEqual({
        feito: undefined,
        erro: 'sem-imdb',
        resolvidos: undefined,
        restam: undefined,
      })
    })
  })

  describe('the Pessoas routes', () => {
    it('keeps only a notice or a reason the page knows in the query', () => {
      const person = PeopleRoutesPerson.options.validateSearch as (
        search: object,
      ) => object
      expect(person({ feito: 'gravado', erro: 'alvo' })).toEqual({
        feito: 'gravado',
        erro: 'alvo',
      })
      expect(person({ feito: '<b>', erro: 'x' })).toEqual({
        feito: undefined,
        erro: undefined,
      })
      const list = PeopleRoutesList.options.validateSearch as (
        search: object,
      ) => object
      expect(list({ erro: 'pessoa' })).toEqual({ erro: 'pessoa' })
      expect(list({ erro: 'x', nome: 3 })).toEqual({ erro: undefined })
      // A refused create comes back with what was typed, strings only.
      expect(
        list({
          erro: 'existe',
          nome: 'Iara',
          apelidos: 'ia',
          dono: 'sim',
          email: 'iara@example.org',
        }),
      ).toEqual({
        erro: 'existe',
        nome: 'Iara',
        apelidos: 'ia',
        dono: 'sim',
        email: 'iara@example.org',
      })
      expect(person({ feito: 'criada' })).toEqual({
        feito: 'criada',
        erro: undefined,
      })
    })
  })

  describe('the rating screen routes', () => {
    it('keeps only a count, a reason, a search and a film the page knows in the query', () => {
      const search = PeopleRoutesScreen.options.validateSearch as (
        search: object,
      ) => object
      expect(
        search({
          feito: '3',
          erro: 'alvo',
          buscar: ' mare ',
          filme: 'tt9000102',
        }),
      ).toEqual({ feito: 3, erro: 'alvo', buscar: 'mare', filme: 'tt9000102' })
      expect(search({ feito: 'x', erro: 'x', filme: 'Q1' })).toEqual({
        feito: undefined,
        erro: undefined,
        buscar: undefined,
        filme: undefined,
      })
    })

    it('sends Dar notas with no film nor search to the rating mode (#1508)', () => {
      const beforeLoad = PeopleRoutesScreen.options.beforeLoad as (ctx: {
        search: Record<string, unknown>
      }) => unknown
      const target = (search: Record<string, unknown>) => {
        try {
          beforeLoad({ search })
        } catch (thrown) {
          if (isRedirect(thrown)) return thrown.options.href
          throw thrown
        }
        return null
      }
      expect(target({})).toBe('/explorar?avaliar=1&visto=nao')
      expect(target({ feito: 2 })).toBe('/explorar?avaliar=1&visto=nao&feito=2')
      expect(target({ filme: 'tt9000102' })).toBeNull()
      expect(target({ buscar: 'mare' })).toBeNull()
    })
  })
})

describe('stats-routes', () => {
  // The Estatísticas' and the Retrospectiva's routes (#620–#629, map #586)
  // before the engine: what they keep of the address, a path that is no
  // year or no group is the 404, the Perfil's pages are never indexed and
  // her Retrospectiva's link preview is its share image.

  type Search = (search: object) => object
  type Deps = (input: { search: object }) => object
  type Loader = (input: { params: object; deps?: object }) => Promise<unknown>
  type Head = (input: { loaderData?: object; params: object }) => {
    meta: object[]
  }

  const search = (route: { options: object }) =>
    (route.options as { validateSearch: Search }).validateSearch
  const deps = (route: { options: object }) =>
    (route.options as { loaderDeps: Deps }).loaderDeps
  const loader = (route: { options: object }) =>
    (route.options as { loader: Loader }).loader
  const head = (route: { options: object }) =>
    (route.options as { head: Head }).head

  const notFound = { isNotFound: true }

  it('keeps a year and a kind of the Estatísticas’ address', () => {
    for (const route of [Stats, PublicStats]) {
      expect(search(route)({ ano: '2025', tipo: 'series' })).toEqual({
        ano: 2025,
        tipo: 'series',
      })
      expect(search(route)({ ano: 'x' })).toEqual({
        ano: undefined,
        tipo: undefined,
      })
    }
    // Her own page reads only the sections of the tab's kind (#1085).
    expect(deps(Stats)({ search: { ano: 2025, tipo: 'series' } })).toEqual({
      year: 2025,
      kind: 'shows',
    })
    expect(deps(Stats)({ search: {} })).toEqual({ year: null, kind: 'all' })
    expect(deps(PublicStats)({ search: { ano: 2025, tipo: 'anime' } })).toEqual(
      { year: 2025, kind: 'anime' },
    )
    expect(deps(PublicStats)({ search: {} })).toEqual({
      year: null,
      kind: 'all',
    })
    expect(search(Review)({ tipo: 'tudo' })).toEqual({ tipo: undefined })
    expect(search(Review)({ tipo: 'filmes' })).toEqual({ tipo: 'filmes' })
    expect(search(PublicReview)({})).toEqual({ tipo: undefined })
  })

  it('keeps each group member once, with the selected year or all years', () => {
    const p = 'bruno,iara,bruno'
    const people = ['bruno', 'iara']
    const selected = search(GroupStats)({ p, ano: '2025' })
    expect(selected).toEqual({ p: 'bruno,iara', ano: 2025 })
    expect(deps(GroupStats)({ search: selected })).toEqual({
      people,
      year: 2025,
    })

    const all = search(GroupStats)({ p })
    expect(all).toEqual({ p: 'bruno,iara', ano: undefined })
    expect(deps(GroupStats)({ search: all })).toEqual({ people, year: null })
  })

  it('keeps only the group’s unique slugs for the Retrospectiva', () => {
    const group = search(GroupReview)({ p: 'bruno,iara,bruno' })
    expect(group).toEqual({ p: 'bruno,iara' })
    expect(deps(GroupReview)({ search: group })).toEqual({
      people: ['bruno', 'iara'],
    })
  })

  it('is the 404 for a path that is no year, or a group of no one', async () => {
    for (const route of [Review, HouseholdReview, PublicReview])
      await expect(
        loader(route)({
          params: { pessoa: 'bruno', casa: 'c', handle: 'ana', ano: 'tudo' },
        }),
      ).rejects.toMatchObject(notFound)
    await expect(
      loader(GroupReview)({ params: { ano: '2025' }, deps: { people: [] } }),
    ).rejects.toMatchObject(notFound)
    await expect(
      loader(GroupReview)({
        params: { ano: '25' },
        deps: { people: ['bruno'] },
      }),
    ).rejects.toMatchObject(notFound)
    await expect(
      loader(GroupStats)({ params: {}, deps: { people: [] } }),
    ).rejects.toMatchObject(notFound)
  })

  it('draws no image for a path that is no year', async () => {
    const { GET: get } = (
      PublicImage.options.server as {
        handlers: {
          GET: (input: {
            request: Request
            params: object
          }) => Promise<Response>
        }
      }
    ).handlers
    const response = await get({
      request: new Request('https://x/u/ana/retrospectiva/tudo/imagem.png'),
      params: { handle: 'ana', ano: 'tudo' },
    })
    expect(response.status).toBe(404)
  })

  it('never indexes her Estatísticas and Retrospectiva', () => {
    expect(head(PublicStats)({ params: {} }).meta).toEqual([
      { name: 'robots', content: 'noindex' },
    ])
    expect(
      head(PublicReview)({
        params: { handle: 'ana' },
        loaderData: {
          origin: null,
          page: { review: { name: 'Ana', year: 2025 } },
        },
      }).meta,
    ).toEqual([{ name: 'robots', content: 'noindex' }])
  })

  /** Ana's 2025 as a kind counts it, or with nothing in it. */
  const previewOf = (kind: StatsKind, none = false) =>
    yearReviewPreviewMeta(
      'https://cinema.example',
      { handle: 'ana', name: 'Ana', year: 2025 },
      kind,
      none
        ? { minutes: 0, titles: 0, numbers: [] }
        : {
            minutes: 1500,
            titles: 15,
            numbers: [
              ...(kind === 'shows'
                ? []
                : [{ key: 'films', value: 12, titles: 12 } as const]),
              ...(kind === 'films'
                ? []
                : [
                    { key: 'shows', value: 3, titles: 3 } as const,
                    { key: 'episodes', value: 71, titles: 3 } as const,
                  ]),
            ],
          },
    )

  it('previews her Retrospectiva with its share image, a description, its url and the alt (#2000)', () => {
    const { meta } = head(PublicReview)({
      params: { handle: 'ana' },
      loaderData: { meta: previewOf('all') },
    })
    const tag = (key: string) =>
      (meta as Record<string, string>[]).find(
        (m) => m.property === key || m.name === key,
      )?.content
    expect(meta).toContainEqual({ name: 'robots', content: 'noindex' })
    expect(meta).toContainEqual({
      title: 'Retrospectiva de 2025 de Ana · Finder',
    })
    expect(tag('og:title')).toBe('Retrospectiva de 2025 de Ana')
    expect(tag('og:description')).toBe(
      '12 filmes, 3 séries e 25 horas em 2025, no Finder',
    )
    expect(tag('og:url')).toBe(
      'https://cinema.example/u/ana/retrospectiva/2025',
    )
    expect(tag('og:image')).toBe(
      'https://cinema.example/u/ana/retrospectiva/2025/imagem.png',
    )
    expect(tag('og:image:type')).toBe('image/png')
    expect(tag('og:image:alt')).toBe(
      'Retrospectiva de 2025 de Ana: 12 filmes, 3 séries e 25 horas em 2025, no Finder',
    )
  })

  it('previews the kind of the address, with its image and its own url (#3324)', () => {
    const tagsOf = (kind: StatsKind, none = false) => {
      return Object.fromEntries(
        previewOf(kind, none).flatMap((tag) =>
          'property' in tag ? [[tag.property, tag.content]] : [],
        ),
      )
    }
    const review = 'https://cinema.example/u/ana/retrospectiva/2025'
    expect(tagsOf('films')).toMatchObject({
      'og:description': '12 filmes e 25 horas em 2025, no Finder',
      'og:url': `${review}?tipo=filmes`,
      'og:image': `${review}/imagem.png?tipo=filmes`,
    })
    expect(tagsOf('shows')).toMatchObject({
      'og:description': '3 séries, 71 episódios e 25 horas em 2025, no Finder',
      'og:url': `${review}?tipo=series`,
      'og:image': `${review}/imagem.png?tipo=series`,
    })
    expect(tagsOf('anime')).toMatchObject({
      'og:description': '15 animes e 25 horas em 2025, no Finder',
      'og:url': `${review}?tipo=anime`,
      'og:image': `${review}/imagem.png?tipo=anime`,
    })
    expect(tagsOf('shows', true)['og:description']).toBe(
      'Nenhuma série em 2025, no Finder',
    )
  })
})

describe('pwa', () => {
  // The installable app (#576): the manifest, its icons, the service worker
  // and the offline page, as a browser asks for them.

  const get = (path: string, method = 'GET') =>
    pwaRequest(new Request(`https://cinema.example${path}`, { method }))

  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47])

  describe('the manifest', () => {
    it('names the app in pt-BR, standalone from /, in the design colours', async () => {
      const response = get('/manifest.webmanifest')

      expect(response?.status).toBe(200)
      expect(response?.headers.get('content-type')).toBe(
        'application/manifest+json',
      )
      expect(response?.headers.get('cache-control')).toBe('no-cache')
      expect(await response!.json()).toMatchObject({
        name: 'Finder',
        short_name: 'Finder',
        lang: 'pt-BR',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        theme_color: '#130c10',
        background_color: '#f6f3f4',
      })
    })

    it('lists icons of 192 and 512, and a maskable 512, each one served as PNG', async () => {
      const { icons } = (await get('/manifest.webmanifest')!.json()) as {
        icons: { src: string; sizes: string; type: string; purpose?: string }[]
      }

      expect(
        icons.map(({ sizes, purpose }) => [sizes, purpose ?? 'any']),
      ).toEqual([
        ['192x192', 'any'],
        ['512x512', 'any'],
        ['512x512', 'maskable'],
      ])
      // The old artwork has a month-long HTTP cache lifetime.
      for (const icon of icons) expect(icon.src).toContain('?finder')
      for (const icon of [
        ...icons,
        { src: '/apple-touch-icon.png', sizes: '180x180' },
      ]) {
        const response = get(icon.src)
        expect(response?.status).toBe(200)
        expect(response?.headers.get('content-type')).toBe('image/png')
        const bytes = new Uint8Array(await response!.arrayBuffer())
        expect(bytes.slice(0, 4)).toEqual(PNG)
        const header = new DataView(bytes.buffer)
        expect(`${header.getUint32(16)}x${header.getUint32(20)}`).toBe(
          icon.sizes,
        )
      }
    })
  })

  describe('the offline page', () => {
    it('says the connection is gone, as a whole page with the app styles', async () => {
      const response = get('/sem-conexao')
      const html = await response!.text()

      expect(response?.headers.get('content-type')).toBe(
        'text/html; charset=utf-8',
      )
      expect(html).toMatch(/^<!DOCTYPE html><html lang="pt-BR">/u)
      expect(html).toContain('rel="icon" type="image/svg+xml" href="data:')
      expect(html).toContain('Sem conexão')
      expect(html).toContain('A página abre sozinha quando a conexão voltar.')
      expect(html).not.toContain('Tentar de novo')
      expect(html).toContain('href="/fonts/fonts.css"')
      expect(html).not.toContain('<script src=')
    })
  })

  describe('the slow page (#2685)', () => {
    it('is the skeleton of each kind of page and the page that did not open, and waits for no stylesheet of fonts', async () => {
      const html = await get('/demorando')!.text()

      for (const shape of ['home', 'grid', 'film', 'list', 'person'])
        expect(html).toContain(`<template data-show="${shape}">`)
      expect(html).toContain('Abrindo a página')
      expect(html).toContain('Esta página não abriu')
      expect(html).toContain('Ir para o início')
      expect(html).not.toMatch(/demorando|Tentar de novo|Sem conexão/)
      expect(html).not.toContain('href="/fonts/fonts.css"')
      expect(html).toContain('<meta name="referrer" content="same-origin">')
    })
  })

  describe('the service worker', () => {
    it('is served at the root, never cached by the browser', async () => {
      const response = get('/sw.js')

      expect(response?.status).toBe(200)
      expect(response?.headers.get('content-type')).toBe(
        'text/javascript; charset=utf-8',
      )
      expect(response?.headers.get('cache-control')).toBe('no-cache')
      expect(response?.headers.get('service-worker-allowed')).toBe('/')
    })

    it('ships push handlers and the offline fallback', async () => {
      const source = await get('/sw.js')!.text()

      expect(source).toContain('const ASSETS = ')
      expect(source).toContain("'/sem-conexao'")
      expect(source).not.toContain('SHELL')
      expect(source).not.toContain("cache: 'reload'")
      expect(source).not.toContain('cacheFirst')
      expect(source).not.toContain('fonts.css')
      expect(source).toContain("addEventListener('push'")
      expect(source).toContain("addEventListener('notificationclick'")
    })
  })

  describe('other paths', () => {
    it('are left to the app', () => {
      expect(get('/sessoes')).toBeNull()
      expect(get('/icons/nada.png')?.status).toBe(404)
    })

    it('refuse anything but GET and HEAD', () => {
      expect(get('/sw.js', 'POST')?.status).toBe(405)
      expect(get('/manifest.webmanifest', 'HEAD')?.status).toBe(200)
    })
  })

  // The service worker (`service-worker.js`) as the browser runs it: its
  // source from `/sw.js`, over a stand-in for the Cache Storage and the
  // network, so the test sees which answers come from the cache (#898).

  const ORIGIN = 'https://cinema.example'

  /** The Cache Storage, one Map of URL to body per cache name. */
  function fakeCaches() {
    const stores = new Map<string, Map<string, string>>()
    const store = (name: string) => {
      if (!stores.has(name)) stores.set(name, new Map())
      return stores.get(name)!
    }
    const keyOf = (request: Request | string) =>
      new URL(typeof request === 'string' ? request : request.url, ORIGIN).href
    const added: (Request | string)[] = []
    const cacheOf = (name: string) => ({
      keys: async () => [...store(name).keys()],
      delete: async (key: string) => store(name).delete(key),
      match: async (request: Request | string) => {
        const body = store(name).get(keyOf(request))
        return body === undefined ? undefined : new Response(body)
      },
      put: async (request: Request, response: Response) => {
        store(name).set(keyOf(request), await response.text())
      },
      add: async (request: Request | string) => {
        added.push(request)
        store(name).set(keyOf(request), `precached ${keyOf(request)}`)
      },
      addAll: async (requests: (Request | string)[]) => {
        for (const request of requests) {
          added.push(request)
          store(name).set(keyOf(request), `precached ${keyOf(request)}`)
        }
      },
    })
    return {
      stores,
      added,
      api: {
        open: async (name: string) => cacheOf(name),
        keys: async () => [...stores.keys()],
        delete: async (name: string) => stores.delete(name),
        match: async (request: Request | string) => {
          for (const name of stores.keys()) {
            const hit = await cacheOf(name).match(request)
            if (hit) return hit
          }
          return undefined
        },
      },
    }
  }

  type Handler = (event: unknown) => void

  async function requestImage(handle: Handler, url: string) {
    const request = new Request(url)
    Object.defineProperty(request, 'destination', { value: 'image' })
    const tasks: Promise<unknown>[] = []
    handle({
      request,
      waitUntil: (p: Promise<unknown>) => tasks.push(p),
      respondWith: (p: Promise<unknown>) => tasks.push(p),
    })
    await Promise.all(tasks)
  }

  /** Runs the worker's source; `network` answers its fetches and counts
   * them. */
  async function startWorker(
    network: (
      url: string,
      signal?: AbortSignal,
    ) => Response | Promise<Response>,
    update?: string[],
    onLine = true,
  ) {
    const script = await pwaRequest(new Request(`${ORIGIN}/sw.js`))!.text()
    const source = update
      ? script.replace(
          /const ASSETS = .*?;/u,
          'const ASSETS = ' + JSON.stringify(update) + ';',
        )
      : script
    const handlers = new Map<string, Handler>()
    let skipped = false
    const fetched: string[] = []
    /** The open pages, each answering what the worker asks it. */
    const tabs: { answer: (data: { url: string }) => unknown }[] = []
    const caches = fakeCaches()
    const self = {
      navigator: {
        onLine,
        storage: {
          estimate: async () => ({ quota: 10 * 1024 ** 2, usage: 0 }),
        },
      },
      registration: { active: !!update },
      location: { origin: ORIGIN },
      addEventListener: (type: string, handler: Handler) =>
        handlers.set(type, handler),
      skipWaiting: async () => {
        skipped = true
      },
      clients: {
        claim: async () => undefined,
        matchAll: async () =>
          tabs.map(({ answer }) => ({
            postMessage: (data: { url: string }, [port]: [MessagePort]) => {
              const said = answer(data)
              if (said !== undefined) port.postMessage(said)
            },
          })),
      },
    }
    const fetch = async (request: Request, init?: RequestInit) => {
      fetched.push(new URL(request.url).pathname)
      return network(request.url, init?.signal ?? undefined)
    }
    runInNewContext(source, {
      setTimeout,
      clearTimeout,
      Date,
      self,
      caches: caches.api,
      fetch,
      URL,
      // In a worker, a path resolves against the worker's origin.
      Request: class extends Request {
        constructor(input: string, init?: RequestInit) {
          super(new URL(input, ORIGIN), init)
        }
      },
      Response,
      // Delivers at once: a real port waits for the event loop, which the
      // fake timers do not turn.
      MessageChannel: class {
        port1: { onmessage?: (event: { data: unknown }) => void } = {}
        port2 = {
          postMessage: (data: unknown) => this.port1.onmessage?.({ data }),
        }
      },
    })

    const lifecycle = async (type: 'install' | 'activate') => {
      let work: Promise<unknown> = Promise.resolve()
      handlers.get(type)!({ waitUntil: (p: Promise<unknown>) => (work = p) })
      await work
    }
    const get = async (path: string, mode?: RequestMode) => {
      let answer: Promise<Response> | null = null
      const request = new Request(`${ORIGIN}${path}`)
      if (mode !== undefined)
        Object.defineProperty(request, 'mode', { value: mode })
      handlers.get('fetch')!({
        request,
        respondWith: (p: Promise<Response>) => (answer = p),
      })
      return answer === null ? null : await (answer as Promise<Response>)
    }
    /** A tab opens `path` as the document `client`. */
    const open = (path: string, client: string, referrer = '') => {
      const request = new Request(`${ORIGIN}${path}`)
      for (const [name, value] of Object.entries({
        mode: 'navigate',
        destination: 'document',
        referrer,
      }))
        Object.defineProperty(request, name, { value })
      let answer: Promise<Response> | undefined
      handlers.get('fetch')!({
        request,
        resultingClientId: client,
        waitUntil: () => undefined,
        respondWith: (p: Promise<Response>) => (answer = p),
      })
      return answer!.then((response) => response.text())
    }
    /** The slow page `client` asks for its answer; what it was told. */
    const ask = (client: string) => {
      const told: unknown[] = []
      handlers.get('message')!({
        data: 'finder-slow',
        source: { id: client },
        ports: [{ postMessage: (data: unknown) => told.push(data) }],
        waitUntil: () => undefined,
      })
      return told
    }
    /** A form leaves some tab. */
    const post = (path: string) =>
      handlers.get('fetch')!({
        request: new Request(`${ORIGIN}${path}`, { method: 'POST' }),
      })
    const image = (url: string) => requestImage(handlers.get('fetch')!, url)
    return {
      lifecycle,
      get,
      open,
      ask,
      post,
      tabs,
      fetched,
      caches,
      image,
      skipped: () => skipped,
    }
  }

  const ok = (url: string) => new Response(`from the network ${url}`)

  describe('the lean service worker (#1736)', () => {
    it('reuses public artwork within the available quota and ignores signed requests', async () => {
      const worker = await startWorker(
        () =>
          new Response('image', { headers: { 'content-type': 'image/jpeg' } }),
      )
      const base = 'https://image.tmdb.org/t/p/w342/'
      for (const path of [
        'a.jpg',
        'a.jpg',
        'b.jpg',
        'a.jpg',
        'private.jpg?token=x',
      ])
        await worker.image(base + path)
      expect(worker.fetched).toEqual([
        '/t/p/w342/a.jpg',
        '/t/p/w342/b.jpg',
        '/t/p/w342/a.jpg',
      ])
    })

    it('stages public bundles before activation without changing the active cache', async () => {
      const asset = '/assets/app-Ab12Cd34.js'
      const worker = await startWorker(ok, [asset])
      worker.caches.stores.set('filmes-old', new Map([['old', 'active']]))
      await worker.lifecycle('install')
      expect(worker.caches.stores.get('filmes-old')?.get('old')).toBe('active')
      expect(await (await worker.get(asset))?.text()).toContain('precached')
      expect(await worker.get(asset + '?private')).toBeNull()
      await worker.lifecycle('activate')
      expect(worker.caches.stores.has('filmes-old')).toBe(false)
    })

    it('finds the files of whatever version a tab is on (#3171)', async () => {
      const old = '/assets/app-Ab12Cd34.js'
      const next = '/assets/app-Ef56Gh78.js'
      const worker = await startWorker(ok, [old])
      await worker.lifecycle('install')
      // The next version waits: its files are in its own cache.
      worker.caches.stores.set(
        'filmes-offline-next',
        new Map([[ORIGIN + next, 'staged']]),
      )
      expect(await (await worker.get(old))?.text()).toContain('precached')
      expect(await (await worker.get(next))?.text()).toBe('staged')
      expect(worker.fetched).toEqual([])
      // One no cache has comes from the server, which keeps the old ones.
      const gone = '/assets/app-Ij90Kl12.js'
      expect(await (await worker.get(gone))?.text()).toContain('network')
    })

    it('precaches only the two fallbacks on install, without forcing cache reload', async () => {
      const worker = await startWorker(ok)
      await worker.lifecycle('install')
      expect(worker.skipped()).toBe(false)

      expect([...worker.caches.stores.keys()]).toEqual([
        expect.stringMatching(/^filmes-offline-/),
      ])
      expect([...[...worker.caches.stores.values()][0]!.keys()]).toEqual([
        `${ORIGIN}/sem-conexao`,
        `${ORIGIN}/demorando`,
      ])
      expect(
        worker.caches.added.map((entry) =>
          entry instanceof Request ? entry.cache : 'default',
        ),
      ).not.toContain('reload')
    })

    it('accepts slow headers and leaves the stream alone', async () => {
      vi.useFakeTimers()
      try {
        const pending = Promise.withResolvers<Response>()
        const body = new TransformStream<Uint8Array, Uint8Array>()
        const worker = await startWorker((_url, signal) => {
          signal?.addEventListener('abort', () => {
            pending.reject(signal.reason)
            void body.writable.abort()
          })
          return pending.promise
        })
        const result = worker.get('/explorar', 'navigate')
        await vi.advanceTimersByTimeAsync(6000)
        pending.resolve(new Response(body.readable))
        const response = await result
        await vi.advanceTimersByTimeAsync(5000)
        const text = response!.text()
        const writer = body.writable.getWriter()
        await writer.write(new TextEncoder().encode('complete'))
        await writer.close()
        expect(await text).toBe('complete')
      } finally {
        vi.useRealTimers()
      }
    })

    it('lets a slow document keep loading past ten seconds and ignores unrelated navigations', async () => {
      vi.useFakeTimers()
      try {
        const pending = Promise.withResolvers<Response>()
        let aborted = false
        const worker = await startWorker((url, signal) => {
          signal?.addEventListener('abort', () => (aborted = true))
          return url.endsWith('/explorar') ? pending.promise : ok(url)
        })
        await worker.lifecycle('install')
        expect(await worker.get('/meus-dados.zip', 'navigate')).toBeNull()
        expect(await worker.get('/api/file', 'navigate')).toBeNull()
        const result = worker.get('/explorar', 'navigate')
        await vi.advanceTimersByTimeAsync(60000)
        expect(await Promise.race([result, Promise.resolve('waiting')])).toBe(
          'waiting',
        )
        expect(aborted).toBe(false)
        pending.resolve(new Response('the slow page'))
        expect(await (await result)?.text()).toBe('the slow page')
      } finally {
        vi.useRealTimers()
      }
    })

    it('answers the offline page at once when the browser knows it is offline', async () => {
      const worker = await startWorker(ok, undefined, false)
      await worker.lifecycle('install')

      const fallback = await worker.get('/sessoes', 'navigate')
      expect(await fallback!.text()).toBe(`precached ${ORIGIN}/sem-conexao`)
      expect(worker.fetched).not.toContain('/sessoes')
    })

    it('leaves the reads of a page to the page, which gives them its limit', async () => {
      const worker = await startWorker(ok)
      expect(await worker.get('/_serverFn/read')).toBeNull()
    })

    it('asks once more for a page that failed, and never a third time', async () => {
      let answers = [new Response('down', { status: 502 }), ok('/sessoes')]
      const worker = await startWorker(() => answers.shift()!)
      await worker.lifecycle('install')
      const page = await worker.get('/sessoes', 'navigate')
      expect(await page!.text()).toContain('from the network')

      answers = [502, 500].map((status) => new Response('down', { status }))
      const failed = await worker.get('/sessoes', 'navigate')
      expect(failed!.status).toBe(500)
      expect(worker.fetched).toHaveLength(4)
    })

    it('asks again only inside the time of a page', async () => {
      vi.useFakeTimers()
      try {
        const pending = Promise.withResolvers<Response>()
        const worker = await startWorker(() => pending.promise)
        const page = worker.get('/sessoes', 'navigate')
        await vi.advanceTimersByTimeAsync(10_000)
        pending.resolve(new Response('down', { status: 502 }))
        expect((await page)!.status).toBe(502)
        expect(worker.fetched).toEqual(['/sessoes'])
      } finally {
        vi.useRealTimers()
      }
    })

    it('serves the cached offline page when a navigation fails', async () => {
      let online = true
      const worker = await startWorker((url) => {
        if (!online) throw new TypeError('offline')
        return ok(url)
      })
      await worker.lifecycle('install')

      const live = await worker.get('/sessoes', 'navigate')
      expect(await live!.text()).toContain('from the network')

      online = false
      const fallback = await worker.get('/sessoes', 'navigate')
      expect(await fallback!.text()).toBe(`precached ${ORIGIN}/sem-conexao`)
    })

    it('leaves fonts, icons, and non-navigation requests to the browser HTTP cache', async () => {
      const worker = await startWorker(ok)
      await worker.lifecycle('install')

      for (const path of [
        '/fonts/archivo-latin-var.woff2',
        '/fonts/fonts.css',
        '/icons/app-icon-192.png?finder',
        '/sessoes',
        '/meus-dados.zip',
        '/mcp',
        '/auth/google',
      ])
        expect(await worker.get(path)).toBeNull()
      expect(worker.fetched).toEqual([])
    })

    it('drops legacy versioned filmes-* caches on activate while keeping filmes-offline', async () => {
      const worker = await startWorker(ok)
      worker.caches.stores.set(
        'filmes-000000000000',
        new Map([[`${ORIGIN}/assets/old-Qq11Ww22.js`, 'old']]),
      )
      await worker.lifecycle('install')
      await worker.lifecycle('activate')

      expect([...worker.caches.stores.keys()]).toEqual([
        expect.stringMatching(/^filmes-offline-/),
      ])
    })
  })

  // A cold open on a slow server (#2685): no page of ours is there to say it.
  describe('a slow cold open', () => {
    const SLOW = `precached ${ORIGIN}/demorando`
    const OFFLINE = `precached ${ORIGIN}/sem-conexao`
    /** The address the slow page leaves from, with the id it was told. */
    const claim = (path: string, id: unknown) =>
      `${ORIGIN}${path}?finder-slow=${String(id)}`

    beforeEach(() => {
      vi.useFakeTimers()
    })
    afterEach(() => {
      vi.useRealTimers()
    })

    /** A worker whose `/explorar` answers when the test says. */
    async function slowServer() {
      const pending: PromiseWithResolvers<Response>[] = []
      const worker = await startWorker((url) => {
        if (!url.endsWith('/explorar')) return ok(url)
        const next = Promise.withResolvers<Response>()
        pending.push(next)
        return next.promise
      })
      await worker.lifecycle('install')
      return { ...worker, pending }
    }
    /** The same, with the slow page already in the tab `cold`. */
    async function waiting() {
      const worker = await slowServer()
      const opened = worker.open('/explorar', 'cold')
      await vi.advanceTimersByTimeAsync(3000)
      expect(await opened).toBe(SLOW)
      return worker
    }

    it('shows the slow page after 3 s, then the one response, with no second request', async () => {
      const worker = await waiting()
      const told = worker.ask('cold')
      // The page's own checks join the same request.
      const again = worker.ask('cold')
      await vi.advanceTimersByTimeAsync(60_000)
      expect(told).toEqual([])
      worker.pending[0]!.resolve(new Response('the page'))
      await vi.advanceTimersByTimeAsync(0)
      expect(told).toEqual(['cold'])
      expect(again).toEqual(['cold'])
      expect(
        await worker.open('/explorar', 'next', claim('/explorar', told[0])),
      ).toBe('the page')
      expect(worker.fetched).toEqual(['/explorar'])
    })

    it('never shows it for a page that answers in time', async () => {
      const worker = await slowServer()
      const opened = worker.open('/explorar', 'cold')
      await vi.advanceTimersByTimeAsync(2900)
      worker.pending[0]!.resolve(new Response('the page'))
      await vi.advanceTimersByTimeAsync(5000)
      expect(await opened).toBe('the page')
    })

    it('leaves a video playing in the page that is leaving for that address', async () => {
      const worker = await slowServer()
      worker.tabs.push(
        { answer: () => false },
        { answer: ({ url }) => url === `${ORIGIN}/explorar` },
      )
      const opened = worker.open('/explorar', 'left')
      await vi.advanceTimersByTimeAsync(20_000)
      worker.pending[0]!.resolve(new Response('the page'))
      expect(await opened).toBe('the page')
    })

    it('does not wait for an open page that never answers', async () => {
      const worker = await slowServer()
      worker.tabs.push({ answer: () => undefined })
      const opened = worker.open('/explorar', 'cold')
      await vi.advanceTimersByTimeAsync(3500)
      expect(await opened).toBe(SLOW)
    })

    it('gives the kept page only to its tab, and once', async () => {
      const worker = await waiting()
      worker.pending[0]!.resolve(new Response('private'))
      const read = async (client: string, referrer: string) => {
        const opened = worker.open('/explorar', client, referrer)
        await vi.advanceTimersByTimeAsync(0)
        worker.pending.at(-1)!.resolve(new Response('fresh'))
        return opened
      }
      expect(await read('other', `${ORIGIN}/explorar`)).toBe('fresh')
      expect(
        await worker.open('/sessoes', 'other', claim('/explorar', 'cold')),
      ).toContain('from the network')
      expect(await read('next', claim('/explorar', 'cold'))).toBe('private')
      expect(await read('next', claim('/explorar', 'cold'))).toBe('fresh')
    })

    it('opens "Sem conexão" when the network fails behind the slow page', async () => {
      const worker = await waiting()
      const told = worker.ask('cold')
      worker.pending[0]!.reject(new TypeError('network'))
      await vi.advanceTimersByTimeAsync(0)
      // It was asked once more by itself.
      expect(told).toEqual([])
      worker.pending[1]!.reject(new TypeError('network'))
      await vi.advanceTimersByTimeAsync(0)
      expect(told).toEqual(['cold'])
      expect(
        await worker.open('/explorar', 'next', claim('/explorar', 'cold')),
      ).toBe(OFFLINE)
      expect(worker.fetched).toEqual(['/explorar', '/explorar'])
    })

    it.each(['/auth/logout', '/api/casa/sair'])(
      'drops the kept page when %s changes who is here',
      async (path) => {
        const worker = await waiting()
        worker.post(path)
        worker.pending[0]!.resolve(new Response('private'))
        const opened = worker.open(
          '/explorar',
          'next',
          claim('/explorar', 'cold'),
        )
        await vi.advanceTimersByTimeAsync(0)
        worker.pending[1]!.resolve(new Response('fresh'))
        expect(await opened).toBe('fresh')
      },
    )

    it('tells a page whose request died with the worker, and forgets one nobody took', async () => {
      const worker = await waiting()
      expect(worker.ask('unknown')).toEqual(['gone'])
      worker.pending[0]!.resolve(new Response('private'))
      await vi.advanceTimersByTimeAsync(30_000)
      expect(worker.ask('cold')).toEqual(['gone'])
    })

    it('keeps loading where the browser names no resulting client', async () => {
      const worker = await slowServer()
      const opened = worker.open('/explorar', '')
      await vi.advanceTimersByTimeAsync(20_000)
      worker.pending[0]!.resolve(new Response('the page'))
      expect(await opened).toBe('the page')
    })
  })
})

describe('my-data-restore', () => {
  const ORIGIN = 'http://localhost:3000'

  const BETO: Owner = {
    person: 'beto',
    name: 'Beto',
    email: 'beto@example.org',
    admin: false,
  }

  const COUNTS = {
    vetoes: 1,
    links: 0,
    stated: 0,
    seen: 12,
    groupPicks: 0,
    watchlist: 0,
    imports: 1,
    programs: 0,
    episodes: 0,
    favorites: 0,
    showStates: 0,
    partRatings: 0,
  }

  const report = (dryRun: boolean): RestoreReport => ({
    person: 'beto',
    from: 'ana',
    sameAccount: false,
    dryRun,
    added: COUNTS,
    kept: { ...COUNTS, seen: 0, vetoes: 0, imports: 0 },
    ignored: {
      sessions: 2,
      people: 0,
      lists: 0,
      social: 1,
      households: 0,
      devices: 0,
      services: 0,
    },
  })

  const PACKAGE = new Uint8Array([0x50, 0x4b, 3, 4, 7])

  /** The engine's restore as a fake: what it was asked, and its answer. */
  const source = (answer: (dryRun: boolean) => Outcome<RestoreReport>) => {
    const asked: Array<{ account: string; zip: number[]; dryRun: boolean }> = []
    const fake: RestoreSource = async ({ account, zip, dryRun }) => {
      asked.push({ account, zip: [...zip], dryRun })
      return answer(dryRun)
    }
    return { fake, asked }
  }

  const success = (dryRun: boolean): Outcome<RestoreReport> => ({
    exitCode: 0,
    output: report(dryRun),
  })

  const refusal = (code: ErrorCode, reason?: ErrorReason) => () =>
    ({
      exitCode: code === 'invalid_usage' ? 2 : 1,
      output: {
        error: {
          code,
          message: `mensagem de ${code}`,
          ...(reason && { reason }),
        },
      },
    }) as Outcome<RestoreReport>

  const post = (fields: Record<string, string | Blob>, origin = ORIGIN) => {
    const form = new FormData()
    for (const [name, value] of Object.entries(fields)) form.set(name, value)
    return mutation({
      headers: { origin },
      fields: form,
    })
  }

  const upload = () =>
    post({
      acao: 'previa',
      pacote: new File([PACKAGE], 'filmes-meus-dados.zip'),
    })

  const locationOf = (response: import('./form-post').Result) =>
    new URL(response.to ?? '', ORIGIN)

  // restoreAction:
  it('a package uploaded is previewed, kept for her Conta, and confirmed', async () => {
    const pending = new PendingRestores()
    const { fake, asked } = source(success)

    const previewed = await restoreAction(
      upload(),
      BETO,
      'conta-b',
      fake,
      ORIGIN,
      pending,
    )

    expect(previewed.to).toBeDefined()
    const at = locationOf(previewed)
    expect(at.pathname).toBe('/meu-gosto/dados')
    expect(at.hash).toBe('#meus-dados')
    const token = at.searchParams.get('restaurar') ?? ''
    expect(pending.preview('conta-b', token)).toEqual(report(true))
    expect(pending.preview('conta-c', token)).toBeNull()

    const done = await restoreAction(
      post({ acao: 'confirmar', restaurar: token }),
      BETO,
      'conta-b',
      fake,
      ORIGIN,
      pending,
    )

    expect(locationOf(done).search).toBe('?restauro=feito')
    expect(asked).toEqual([
      { account: 'conta-b', zip: [...PACKAGE], dryRun: true },
      { account: 'conta-b', zip: [...PACKAGE], dryRun: false },
    ])
    expect(pending.preview('conta-b', token)).toBeNull()
  })

  it('a confirm with a token of another Conta, or one forgotten, restores nothing', async () => {
    const pending = new PendingRestores()
    const { fake, asked } = source(success)
    const token = locationOf(
      await restoreAction(upload(), BETO, 'conta-b', fake, ORIGIN, pending),
    ).searchParams.get('restaurar')!

    for (const [account, sent] of [
      ['conta-c', token],
      ['conta-b', 'outro'],
    ] as const) {
      const response = await restoreAction(
        post({ acao: 'confirmar', restaurar: sent }),
        BETO,
        account,
        fake,
        ORIGIN,
        pending,
      )
      expect(locationOf(response).search).toBe('?restauro-erro=expirou')
    }
    expect(asked.filter((a) => !a.dryRun)).toEqual([])
  })

  it('says why: no file, no package, an unknown version, no Conta', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    const cases = [
      [post({ acao: 'previa' }), 'conta-b', success, 'sem-arquivo'],
      [
        upload(),
        'conta-b',
        refusal('invalid_usage', 'not_my_data'),
        'nao-e-pacote',
      ],
      [
        upload(),
        'conta-b',
        refusal('invalid_usage', 'unknown_version'),
        'versao',
      ],
      [upload(), undefined, success, 'sem-conta'],
      [upload(), 'conta-b', refusal('internal'), 'falha'],
    ] as const
    for (const [request, account, answer, reason] of cases) {
      const response = await restoreAction(
        request,
        BETO,
        account,
        source(answer).fake,
        ORIGIN,
        new PendingRestores(),
      )
      expect(locationOf(response).search).toBe(`?restauro-erro=${reason}`)
    }
    errors.mockRestore()
  })

  it('sends who is not logged in to log in, and refuses another site', async () => {
    const { fake, asked } = source(success)
    const pending = new PendingRestores()

    const anonymous = await restoreAction(
      upload(),
      null,
      undefined,
      fake,
      ORIGIN,
      pending,
    )
    const foreign = await restoreAction(
      post({ acao: 'previa' }, 'https://outro.example'),
      BETO,
      'conta-b',
      fake,
      ORIGIN,
      pending,
    )

    expect(locationOf(anonymous).pathname).toBe('/entrar')
    expect(foreign.status).toBe(403)
    expect(asked).toEqual([])
  })

  // PendingRestores:
  it('forgets an upload after half an hour, and keeps only the latest few', () => {
    let now = 0
    const pending = new PendingRestores(() => now, 2)
    const first = pending.keep('conta-b', PACKAGE, report(true))
    now = 31 * 60 * 1000
    expect(pending.preview('conta-b', first)).toBeNull()

    const tokens = ['a', 'b', 'c'].map((account) =>
      pending.keep(account, PACKAGE, report(true)),
    )
    expect(pending.preview('a', tokens[0]!)).toBeNull()
    expect(pending.preview('c', tokens[2]!)).toEqual(report(true))
  })
})
