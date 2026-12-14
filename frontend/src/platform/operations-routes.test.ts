import { describe, expect, it } from 'vite-plus/test'
import { Route as Screen } from '#/routes/_owner/diario/index'
import { Route as Household } from '#/routes/_owner/casas/$casa'
import { Route as List } from '#/routes/_owner/casas/index'
import { Route as New } from '#/routes/_owner/casas/nova'
import { Route as ImdbDownload } from '#/routes/exportar/imdb[.]csv'
import { Route as LetterboxdDownload } from '#/routes/exportar/letterboxd[.]csv'
import { Route as Form } from '#/routes/_owner/sessoes/$sessao/contar'
import { Route as Sessions } from '#/routes/_owner/sessoes/index'
import { feedBefore } from '#/content/feed'
import { followNotice } from '#/content/profile'
import { Route as Feed } from '#/routes/_owner/feed'
import { Route as Profile } from '#/routes/u/$handle/index'
import { Route as Following } from '#/routes/u/$handle/seguindo'
import { Route as Followers } from '#/routes/u/$handle/seguidores'
import { Route as Report } from '#/routes/operacoes/relatorio[.]md'
import { Route as Page } from '#/routes/_owner/operacoes'
import { Route as Home } from '#/routes/_owner/index'

describe('the Diário routes', () => {
  // An old `?pagina=` is dropped: the list opens at the first page (#895).
  it('keeps only what the page knows in the query', () => {
    const search = Screen.options.validateSearch as (search: object) => object
    expect(
      search({
        feito: 'editado',
        erro: 'alvo',
        buscar: ' farol ',
        filme: 'tt9000101',
        editar: '2026-11-20-1',
        pagina: '2',
      }),
    ).toEqual({
      feito: 'editado',
      erro: 'alvo',
      buscar: 'farol',
      filme: 'tt9000101',
      editar: '2026-11-20-1',
    })
    expect(
      search({
        feito: 'x',
        erro: 'x',
        filme: 'Q1',
        editar: '../a',
        pagina: '0',
      }),
    ).toEqual({
      feito: undefined,
      erro: undefined,
      buscar: undefined,
      filme: undefined,
      editar: undefined,
    })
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
    // The Feed keeps only the people search (#929).
    const feed = Feed.options.validateSearch as (s: object) => object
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
    ).toEqual({ sql: 'SELECT 1', feito: 'avaliando', erro: 'sem-pasta' })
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
    stremio: undefined,
  })
})
