// The loaders of Nova Sessão (#272, #650, #930), a Session's page (#1059)
// and the Fila (#274): the query each page keeps, and what each reads. The server functions are
// faked: their own tests run the engine.
import { QueryClient } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { Route as Queue } from '#/routes/_owner/meu-gosto/fila'
import { Route as SessionPage } from '#/routes/_owner/sessoes/$sessao/index'
import { Route as NewSession } from '#/routes/_owner/sessoes/nova'

const calls = vi.hoisted(() => ({
  list: [] as string[],
  options: { moods: [] } as { moods: string[]; lastHousehold?: string },
}))

vi.mock('#/content/sessions', async (original) => ({
  ...(await original<object>()),
  readRequestOptions: () => Promise.resolve(calls.options),
  draftFor: (note?: string, repeat?: string, household?: string) =>
    Promise.resolve(note ?? repeat ?? household ?? null),
  readStaleSessions: () => Promise.resolve([]),
  readSessionPage: () =>
    Promise.resolve({
      session: { id: 's1', open: true, version: 2, attendees: [] },
      billboard: null,
    }),
  readSessionSeenCheck: (input: { data: string }) => {
    calls.list.push(`seen ${input.data}`)
    return Promise.resolve([])
  },
}))
vi.mock('#/content/catalog-search', async (original) => ({
  ...(await original<object>()),
  searchFor: (query: string | undefined) => {
    calls.list.push(`search ${query}`)
    return Promise.resolve(query === undefined ? null : { query })
  },
}))
vi.mock('#/content/imports', async (original) => ({
  ...(await original<object>()),
  readQueue: () => Promise.resolve({ items: [] }),
}))

type Fn = (context: object) => unknown
const option = (route: { options: object }, name: string) =>
  (route.options as Record<string, unknown>)[name] as Fn

beforeEach(() => {
  calls.list = []
  calls.options = { moods: [] }
})

describe('Nova Sessão', () => {
  const search = (query: object) =>
    option(NewSession, 'validateSearch')(query) as Record<string, unknown>

  it('keeps the group to start with as the text it came in', () => {
    expect(search({ presentes: 'bruno,iara' }).presentes).toBe('bruno,iara')
    expect(search({ presentes: ['bruno', 'iara'] }).presentes).toBe(
      'bruno,iara',
    )
    expect(search({ presentes: 'bruno,<b>,iara' }).presentes).toBe('bruno,iara')
    expect(search({ presentes: '<b>' }).presentes).toBeUndefined()
    expect(search({ presentes: 3 }).presentes).toBeUndefined()
  })

  it('keeps only the kind, the repeat and the answer it knows', () => {
    expect(
      search({ tipo: 'serie', repetir: 's1', programa: 'salvo' }),
    ).toMatchObject({ tipo: 'serie', repetir: 's1', programa: 'salvo' })
    expect(search({ tipo: 'filme', repetir: '', programa: 'x' })).toMatchObject(
      {
        tipo: undefined,
        repetir: undefined,
        programa: undefined,
      },
    )
  })

  it('reads the options, the search and the draft the address asks', async () => {
    const deps = option(
      NewSession,
      'loaderDeps',
    )({
      search: { buscar: 'cais', repetir: 's1' },
    })
    expect(deps).toEqual({
      buscar: 'cais',
      nota: undefined,
      repetir: 's1',
      casa: undefined,
    })
    expect(await option(NewSession, 'loader')({ deps })).toEqual({
      options: { moods: [] },
      search: { query: 'cais' },
      draft: 's1',
      stale: [],
    })
  })

  it('opens empty with nothing asked, not on the Casa of her last Session (#1480)', async () => {
    calls.options = { moods: [], lastHousehold: 'casa-do-bruno' }
    const load = async (search: object) =>
      (
        (await option(
          NewSession,
          'loader',
        )({ deps: option(NewSession, 'loaderDeps')({ search }) })) as {
          draft: unknown
        }
      ).draft
    expect(await load({})).toBeNull()
    expect(await load({ nota: 'n1' })).toBe('n1')
    expect(await load({ repetir: 's1' })).toBe('s1')
    expect(await load({ casa: 'outra' })).toBe('outra')
  })

  it('keeps the step of the flow, and a step does not read the page again (#1480)', () => {
    expect(search({ passo: 'clima' }).passo).toBe('clima')
    expect(search({ passo: 'resumo' }).passo).toBe('resumo')
    expect(search({ passo: 'x' }).passo).toBeUndefined()
    const reload = option(NewSession, 'shouldReload')
    expect(reload({ cause: 'stay' })).toBe(false)
    expect(reload({ cause: 'enter' })).toBe(true)
  })
})

describe('a Session’s page', () => {
  const load = () =>
    option(
      SessionPage,
      'loader',
    )({
      params: { sessao: 's1' },
      deps: {},
      location: { search: {} },
      context: { queryClient: new QueryClient() },
    })

  it('reads Quem já viu? on the server, in the data the hydration has, for the first load and the page without the JavaScript', async () => {
    expect(await load()).toMatchObject({ seenCheck: [] })
    expect(calls.list).toEqual(['seen s1'])
  })

  it('leaves Quem já viu? to the screen in the browser, so the Cartaz comes first (#1059)', async () => {
    vi.stubGlobal('window', {})
    try {
      expect(await load()).toMatchObject({ seenCheck: undefined })
      expect(calls.list).toEqual([])
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

describe('the Fila', () => {
  it('searches the Catálogo only for a film it names', async () => {
    const load = (deps: object) => option(Queue, 'loader')({ deps })
    expect(await load({ buscar: 'perdido' })).toEqual({
      queue: { items: [] },
      search: null,
    })
    expect(calls.list).toEqual([])
    expect(await load({ buscar: 'perdido', para: 'item-1' })).toEqual({
      queue: { items: [] },
      search: { query: 'perdido' },
    })
    expect(
      option(Queue, 'loaderDeps')({ search: { buscar: 'x', para: 'y' } }),
    ).toEqual({ buscar: 'x', para: 'y' })
  })
})
