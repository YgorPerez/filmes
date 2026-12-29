// @vitest-environment happy-dom
// A title's sheet ahead of the tap (#4698): what it says while the title is
// read, and what reaching for a card reads.
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import type { ReactNode } from 'react'
import { hydrateRoot } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vite-plus/test'
import { FilmSheetHost, GalleryPoster } from './gallery'
import { TitleSheetAhead, titleIntent } from './title-ahead'

const read = vi.hoisted(() =>
  // The title never comes: the sheet stays as it opened.
  vi.fn<(asked: { data: { id: string } }) => Promise<never>>(
    () => new Promise(() => {}),
  ),
)
vi.mock('#/content/film-page', async (original) => ({
  ...(await original<object>()),
  readTitleBundle: read,
}))

afterEach(() => {
  cleanup()
  read.mockClear()
})

const page = (children: ReactNode) => (
  <QueryClientProvider client={new QueryClient()}>
    {children}
  </QueryClientProvider>
)

it('says the name the card knows while the title is read', async () => {
  render(
    page(
      <TitleSheetAhead id="tt9000602" name="Casa Vazia" onClose={() => {}} />,
    ),
  )
  expect(
    await screen.findByRole(
      'heading',
      { name: 'Casa Vazia' },
      { timeout: 10_000 },
    ),
  ).toBeTruthy()
  expect(screen.getByRole('status').textContent).not.toBe('')
})

it('reads the title once, as a press reaches for its card', async () => {
  const link = titleIntent(new QueryClient(), 'tt9000602')
  render(
    <a href="/filme/tt9000602" {...link}>
      Casa Vazia
    </a>,
  )
  const card = screen.getByRole('link')
  expect(read).not.toHaveBeenCalled()
  fireEvent.pointerDown(card)
  fireEvent.pointerDown(card)
  await waitFor(() => expect(read).toHaveBeenCalled())
  expect(read).toHaveBeenCalledOnce()
  expect(read.mock.calls[0]![0].data.id).toBe('tt9000602')
})

it('keeps a real link without building a page navigation for a sheet', async () => {
  const open = vi.fn<(id: string) => void>()
  const build = vi.fn<() => void>()
  const root = createRootRoute()
  const gallery = createRoute({
    getParentRoute: () => root,
    path: '/',
    component: () => (
      <FilmSheetHost sheet={{ onOpen: open, onClose: vi.fn<() => void>() }}>
        <GalleryPoster film={{ id: 'tt9000602', title: 'Casa Vazia' }} n={1} />
      </FilmSheetHost>
    ),
  })
  const film = createRoute({
    getParentRoute: () => root,
    path: '/filme/$id',
    component: () => null,
    search: {
      middlewares: [
        ({ search, next }) => {
          build()
          return next(search)
        },
      ],
    },
  })
  const router = createRouter({
    routeTree: root.addChildren([gallery, film]),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  })
  render(page(<RouterProvider router={router} />))
  const card = await screen.findByRole('link')
  expect(card.getAttribute('href')).toBe('/filme/tt9000602')
  fireEvent.click(card)
  expect(open).toHaveBeenCalledWith('tt9000602')
  expect(build).not.toHaveBeenCalled()
})

it('hydrates the season link and leaves modified clicks to the browser', async () => {
  const open = vi.fn<(id: string) => void>()
  const wrong = vi.fn<(error: unknown) => void>()
  const app = () =>
    page(
      <FilmSheetHost sheet={{ onOpen: open, onClose: vi.fn<() => void>() }}>
        <GalleryPoster
          film={{ id: 'tt9000602', title: 'Casa Vazia', kind: 'show' }}
          season={3}
          n={1}
        />
      </FilmSheetHost>,
    )
  const root = document.createElement('div')
  root.innerHTML = renderToString(app())
  document.body.append(root)
  const link = screen.getByRole('link')
  expect(link.getAttribute('href')).toBe('/serie/tt9000602?temporada=3')
  const shown = await act(async () =>
    hydrateRoot(root, app(), { onRecoverableError: wrong }),
  )
  try {
    expect(screen.getByRole('link')).toBe(link)
    expect(wrong).not.toHaveBeenCalled()
    // Check the browser default after React, then stop the test navigating.
    const allowed: boolean[] = []
    for (const modifier of ['ctrlKey', 'metaKey', 'shiftKey', 'altKey']) {
      window.addEventListener(
        'click',
        (event) => {
          allowed.push(!event.defaultPrevented)
          event.preventDefault()
        },
        { once: true },
      )
      fireEvent.click(link, { [modifier]: true })
    }
    expect(allowed).toEqual([true, true, true, true])
    expect(open).not.toHaveBeenCalled()
    expect(fireEvent.click(link)).toBe(false)
    expect(open).toHaveBeenCalledExactlyOnceWith('tt9000602')
  } finally {
    await act(async () => shown.unmount())
    root.remove()
  }
})
