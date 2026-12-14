// @vitest-environment happy-dom
// The Galeria's film sheet (#990): a plain click on a film's link opens the
// film's page in a sheet over the screen, a click for a new tab stays the
// link's; the sheet reads the film (here, from the query's cache) and an
// action's answer that comes back to the film stays in it.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import type { GalleryFilm, GalleryPage } from '#/platform/gallery'
import { FilmScreen } from './film-page'
import { FILM_PAGE } from './film-sections'
import { FILM_PAGE_SAMPLE } from './film-page.fixture'
import { FilmViewSheet } from './film-view'
import { FilmSheetHost, useFilmLinkClick } from './gallery'
import { answerOf, filmViewQuery } from './film-view-query'
import { galleryQuery, nominationSessionsQuery } from './gallery-query'

// What a poster says once an action changed it (#1695): the server
// function is faked; its own test runs the engine.
const read = vi.hoisted(() => ({ gallery: 0, mark: [] as string[] }))
vi.mock('#/content/gallery', () => ({
  readGallery: () => {
    read.gallery++
    return Promise.resolve(null)
  },
  readPosterMark: ({ data }: { data: string }) => {
    read.mark.push(data)
    return Promise.resolve({ seen: 9, watchlist: null })
  },
  readNominationSessions: () => Promise.resolve([]),
  readRatingMode: () => Promise.resolve(null),
}))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  read.gallery = 0
  read.mark = []
})

function Link({ id }: { id: string }) {
  return (
    <a href={`/filme/${id}`} onClick={useFilmLinkClick(id)}>
      Cais 2 (2012)
    </a>
  )
}

/** The host over a cache that already has the film, so nothing is read. */
function renderHost(client = filmClient()) {
  return render(
    <QueryClientProvider client={client}>
      <FilmSheetHost>
        <Link id={FILM_PAGE_SAMPLE.id} />
      </FilmSheetHost>
    </QueryClientProvider>,
  )
}

function filmClient() {
  const client = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, retry: false } },
  })
  client.setQueryData(filmViewQuery(FILM_PAGE_SAMPLE.id).queryKey, {
    page: FILM_PAGE_SAMPLE,
    friends: null,
    providers: null,
  })
  return client
}

const poster = (id: string, seen: GalleryFilm['seen']): GalleryFilm => ({
  id,
  title: id,
  year: 2012,
  rating: '7,4',
  poster: null,
  seen,
  watchlist: 'Letterboxd',
})

const page = (films: GalleryFilm[], next: string | null): GalleryPage => ({
  films,
  total: 48,
  next,
})

/** Posts the sheet's first action; the server answers back to the film. */
async function postInSheet(to: string) {
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve(Response.json({ to }))),
  )
  fireEvent.click(screen.getByRole('link', { name: 'Cais 2 (2012)' }))
  const sheet = await screen.findByRole('dialog', { hidden: true })
  const form = Array.from(sheet.querySelectorAll('form')).find((f) =>
    f.getAttribute('action')?.endsWith('/acao'),
  )
  fireEvent.submit(form!)
}

describe('FilmSheetHost', () => {
  it('stamps the poster with what an action in the sheet did, in every Galeria that holds it (#1695)', async () => {
    const client = filmClient()
    const id = FILM_PAGE_SAMPLE.id
    // "Não vi", two pages read: the film is on the second.
    const unseen = galleryQuery({ visto: 'nao' }).queryKey
    client.setQueryData(unseen, {
      pages: [
        page([poster('tt9000104', null)], 'c1'),
        page([poster(id, null), poster('tt9000105', null)], null),
      ],
      pageParams: [undefined, 'c1'],
    })
    const other = galleryQuery({ genero: 'Drama' }).queryKey
    client.setQueryData(other, {
      pages: [page([poster(id, 'seen')], null)],
      pageParams: [undefined],
    })
    client.setQueryData(nominationSessionsQuery().queryKey, [])
    renderHost(client)

    await postInSheet(`/filme/${id}?feito=nota`)

    await waitFor(() =>
      expect(client.getQueryData(unseen)).toEqual({
        pages: [
          page([poster('tt9000104', null)], 'c1'),
          // She marked it seen: it stays where it was until the next read.
          page(
            [{ ...poster(id, 9), watchlist: null }, poster('tt9000105', null)],
            null,
          ),
        ],
        pageParams: [undefined, 'c1'],
      }),
    )
    expect(client.getQueryData(other)).toEqual({
      pages: [page([{ ...poster(id, 9), watchlist: null }], null)],
      pageParams: [undefined],
    })
    expect(read.mark).toEqual([id])
    // No page is read again.
    expect(read.gallery).toBe(0)
    expect(client.getQueryState(unseen)?.isInvalidated).toBe(false)
  })
})

describe('FilmSheetHost navigation', () => {
  it('reads no mark when no Galeria holds the film', async () => {
    renderHost()
    await postInSheet(`/filme/${FILM_PAGE_SAMPLE.id}?feito=nota`)
    await waitFor(() =>
      expect(
        screen.getByRole('dialog', { hidden: true }).textContent,
      ).toContain('Nota'),
    )
    expect(read.mark).toEqual([])
  })

  it('opens the film in a sheet on a plain click, and closes it', async () => {
    renderHost()
    const link = screen.getByRole('link', { name: 'Cais 2 (2012)' })
    expect(fireEvent.click(link)).toBe(false)
    const sheet = await screen.findByRole('dialog', { hidden: true })
    expect(
      within(sheet).getByRole('heading', {
        level: 2,
        name: 'Cais 2',
        hidden: true,
      }),
    ).toBeTruthy()
    fireEvent.click(
      within(sheet).getByRole('button', { name: 'Fechar', hidden: true }),
    )
    expect(screen.queryByRole('dialog', { hidden: true })).toBeNull()
  })

  it('leaves a click for a new tab to the link', () => {
    renderHost()
    const link = screen.getByRole('link', { name: 'Cais 2 (2012)' })
    expect(fireEvent.click(link, { ctrlKey: true })).toBe(true)
    expect(screen.queryByRole('dialog', { hidden: true })).toBeNull()
  })

  it('is a plain link without a host', () => {
    render(<Link id="tt9016502" />)
    const link = screen.getByRole('link', { name: 'Cais 2 (2012)' })
    expect(fireEvent.click(link)).toBe(true)
  })
})

describe('FilmScreen', () => {
  it('stamps the poster of the Explorar she came from, which is not read again (#1695)', async () => {
    const client = filmClient()
    const id = FILM_PAGE_SAMPLE.id
    const unseen = galleryQuery({ visto: 'nao' }).queryKey
    client.setQueryData(unseen, {
      pages: [page([poster('tt9000104', null), poster(id, null)], null)],
      pageParams: [undefined],
    })
    const router = createRouter({
      routeTree: createRootRoute({
        component: () => <FilmScreen page={FILM_PAGE_SAMPLE} />,
      }),
      history: createMemoryHistory({ initialEntries: [`/filme/${id}`] }),
      context: { queryClient: client },
    })
    render(
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(Response.json({ to: `/filme/${id}?feito=nota` })),
      ),
    )
    const form = await waitFor(() => {
      const found = Array.from(document.querySelectorAll('form')).find((f) =>
        f.getAttribute('action')?.endsWith('/acao'),
      )
      if (!found) throw new Error('no action yet')
      return found
    })

    fireEvent.submit(form)

    await waitFor(() =>
      expect(client.getQueryData(unseen)).toEqual({
        pages: [
          page(
            [poster('tt9000104', null), { ...poster(id, 9), watchlist: null }],
            null,
          ),
        ],
        pageParams: [undefined],
      }),
    )
    // The post made every query old; the stamp makes the Galeria's new
    // again, so going back to it reads no page.
    expect(client.getQueryState(unseen)?.isInvalidated).toBe(false)
    expect(read.gallery).toBe(0)
  })
})

describe('FilmViewSheet', () => {
  it('shows the page’s skeleton while it reads, and links the page', () => {
    render(
      <FilmViewSheet
        id="tt9016502"
        open
        onClose={() => {}}
        state={{ status: 'loading' }}
      />,
    )
    const sheet = screen.getByRole('dialog', { hidden: true })
    expect(sheet.querySelector('[aria-busy="true"]')).toBeTruthy()
    expect(
      within(sheet).getByRole('link', {
        name: FILM_PAGE.openPage,
        hidden: true,
      }),
    ).toHaveProperty('href', expect.stringMatching(/\/filme\/tt9016502$/))
  })

  it('says the Catálogo has no such film', () => {
    render(
      <FilmViewSheet
        id="tt0000000"
        open
        onClose={() => {}}
        state={{
          status: 'ready',
          data: { page: 'unknown', friends: null, providers: null },
        }}
      />,
    )
    expect(
      screen.getByText(FILM_PAGE.unknown.title, { ignore: 'script' }),
    ).toBeTruthy()
  })
})

describe('answerOf', () => {
  it('reads what an action did when it comes back to the film', () => {
    expect(answerOf('/filme/tt9016502?feito=nota', 'tt9016502')).toEqual({
      notice: 'nota',
      refusal: undefined,
      done: undefined,
    })
    expect(answerOf('/serie/tt9050703?erro=item', 'tt9050703')).toMatchObject({
      refusal: 'item',
    })
  })

  it('lets an answer that goes elsewhere go there', () => {
    expect(answerOf('/diario?filme=tt9016502', 'tt9016502')).toBeNull()
    expect(answerOf('/filme/tt9000101?feito=nota', 'tt9016502')).toBeNull()
  })
})
