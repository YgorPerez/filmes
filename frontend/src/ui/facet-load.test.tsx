// @vitest-environment happy-dom
// What the page of a studio, a country or a language keeps between two visits (#3817).
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, expect, test, vi } from 'vite-plus/test'
import { useKeptListPages } from './cursor-list'
import { loadFacet, useFacetTitles } from './facet-load'
import { galleryQuery } from './gallery-query'

const { header, titles } = vi.hoisted(() => ({
  header: vi.fn<() => Promise<unknown>>(),
  titles: vi.fn<() => Promise<unknown>>(),
}))
vi.mock('#/content/facet-page', () => ({ readFacetPage: header }))
vi.mock('#/content/gallery', async (original) => ({
  ...(await original<object>()),
  readGallery: titles,
}))

afterEach(cleanup)

const BRASIL = { kind: 'country', id: 'Q155' } as const
const PAGE = { ...BRASIL, name: 'Brasil', total: 1, shows: 0, seen: null }
const TITLES = {
  films: [{ id: 'tt9000101', title: 'Cais' }],
  total: 1,
  next: null,
  options: {},
  warnings: [],
}

/** A visit: what the loader gives, and what the grid shows as it opens. */
async function visit(queryClient: QueryClient) {
  const { page } = await loadFacet({
    route: { id: '/pais/$id' },
    params: { id: BRASIL.id },
    search: {},
    context: { owner: null, origin: '', queryClient },
    cause: 'enter',
  })
  const { result, unmount } = renderHook(() => useFacetTitles(BRASIL, {}), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    ),
  })
  return { page, shown: () => result.current.list?.pages[0], leave: unmount }
}

test('a page the server could not read is read again on the next visit, and one that came is not', async () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  header.mockResolvedValue(null)
  titles.mockResolvedValue(null)
  const failed = await visit(client)
  expect(failed.page).toBeNull()
  expect(failed.shown()).toBeNull()
  failed.leave()

  header.mockResolvedValue(PAGE)
  titles.mockResolvedValue(TITLES)
  const back = await visit(client)
  expect(back.page).toEqual(PAGE)
  await waitFor(() => expect(back.shown()).toEqual(TITLES))
  back.leave()

  header.mockClear()
  titles.mockClear()
  const again = await visit(client)
  expect(again.shown()).toEqual(TITLES)
  expect(header).not.toHaveBeenCalled()
  expect(titles).not.toHaveBeenCalled()
})

test('Explorar, whose first page the server could not read, reads it as she comes back', async () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  const query = galleryQuery({}, undefined)
  client.setQueryData(query.queryKey, {
    pages: [null],
    pageParams: [undefined],
  })
  titles.mockResolvedValue(TITLES)
  const { result } = renderHook(() => useKeptListPages(query), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  })
  await waitFor(() => expect(result.current.list?.pages[0]).toEqual(TITLES))
})
