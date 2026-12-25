// @vitest-environment happy-dom
// The Notas that wait for Pronto (#144, #923), on the page of one film and in the browser that keeps them: a reload,
// another tab, another Pessoa, a browser that keeps nothing and the server's drawing.
import type { FilmCard, RatingQueue } from '@filmes/engine'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router'
import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState, useSyncExternalStore } from 'react'
import { hydrateRoot } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { afterEach, expect, test, vi } from 'vite-plus/test'
import { comboboxParts } from './ds/combobox-loader'
import { GridRate, NO_MARKS, useRateTap } from './grid-rate'
import { RateFoot, RatingScreen } from './ratings'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  localStorage.clear()
  document.body.innerHTML = ''
})

const film: FilmCard = {
  id: 'tt9000301',
  title: 'Cais 3',
  originalTitle: null,
  year: 2019,
  runtime: 100,
  directors: [],
  poster: null,
  synopsis: null,
  attributions: [],
  kind: 'film',
  endYear: null,
  seasons: null,
}
const queueOf = (person: string): RatingQueue => ({
  person,
  rated: 32,
  needed: 20,
  films: [],
})

/** The page of `film` for one Pessoa, and the way to give it to another. */
async function page(first: string) {
  let person = first
  const heard = new Set<() => void>()
  const Page = () => {
    const now = useSyncExternalStore(
      (changed) => {
        heard.add(changed)
        return () => heard.delete(changed)
      },
      () => person,
      () => person,
    )
    return (
      <RatingScreen
        queue={queueOf(now)}
        search={null}
        film={film.id}
        picked={film}
      />
    )
  }
  const router = createRouter({
    routeTree: createRootRoute({ component: Page }),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  })
  await router.load()
  return {
    app: (
      <QueryClientProvider client={new QueryClient()}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    ),
    become: (next: string) =>
      act(() => {
        person = next
        for (const changed of heard) changed()
      }),
  }
}

const rateFilm = (stars: string) =>
  userEvent.click(screen.getByRole('button', { name: stars }))
const waiting = () => screen.queryByRole('region', { name: 'Ainda não salvas' })
const kept = (person: string) =>
  Object.keys(
    (
      JSON.parse(
        localStorage.getItem(`filmes-notas:${person}`) ?? '{"ratings":{}}',
      ) as { ratings: object }
    ).ratings,
  )

/** What another tab writes, which this one hears from the browser. */
function otherTab(person: string, id: string, title: string) {
  const key = `filmes-notas:${person}`
  const draft = JSON.parse(localStorage.getItem(key) ?? '{}') as {
    ratings?: object
    history?: string[]
  }
  localStorage.setItem(
    key,
    JSON.stringify({
      skipped: [],
      sent: [],
      history: [...(draft.history ?? []), id],
      ratings: { ...draft.ratings, [id]: { title, year: 2001, rating: 6 } },
    }),
  )
  act(() => void window.dispatchEvent(new StorageEvent('storage', { key })))
}

test('a Nota not saved yet is there when the page opens again', async () => {
  const { unmount } = render((await page('iara')).app)
  await rateFilm('4 de 5 estrelas')
  expect(within(waiting()!).getByText('Cais 3')).toBeTruthy()
  unmount()
  render((await page('iara')).app)
  expect(within(waiting()!).getByText('Cais 3')).toBeTruthy()
})

test('a Nota given in another tab shows, and the next one here keeps it', async () => {
  render((await page('iara')).app)
  await rateFilm('4 de 5 estrelas')
  otherTab('iara', 'tt9000302', 'Porão Escuro')
  expect(within(waiting()!).getByText('Porão Escuro')).toBeTruthy()
  await userEvent.click(
    screen.getByRole('button', { name: 'Tirar a Nota de Cais 3' }),
  )
  expect(kept('iara')).toEqual(['tt9000302'])
})

test('another Pessoa on the same page starts with none of hers', async () => {
  const { app, become } = await page('iara')
  render(app)
  await rateFilm('4 de 5 estrelas')
  become('bruno')
  expect(waiting()).toBeNull()
  await rateFilm('2 de 5 estrelas')
  expect(kept('iara')).toEqual(['tt9000301'])
  expect(kept('bruno')).toEqual(['tt9000301'])
})

test('the server draws none of them, and the browser takes its page as it is', async () => {
  otherTab('iara', 'tt9000302', 'Porão Escuro')
  const wrong = vi.fn<(error: unknown) => void>()
  // The search's field, loaded: the server would draw it in a second part.
  await comboboxParts.preload()
  const html = renderToString((await page('iara')).app)
  expect(html).not.toContain('Porão Escuro')
  const root = document.createElement('div')
  root.innerHTML = html
  document.body.append(root)
  const { app } = await page('iara')
  const shown = await act(async () =>
    hydrateRoot(root, app, { onRecoverableError: wrong }),
  )
  await waitFor(() => expect(waiting()?.textContent).toContain('Porão Escuro'))
  expect(wrong).not.toHaveBeenCalled()
  await act(async () => shown.unmount())
})

/** One title of Explorar with Dar notas on, and its foot. */
function Explorar({ person }: { person: string }) {
  const [marks, setMarks] = useState(NO_MARKS)
  const foot = <RateFoot owner={{ person, name: 'Iara' }} search={{}} />
  return (
    <GridRate
      value={{ on: true, href: '/', toggle: () => {}, marks, setMarks, foot }}
    >
      <Poster />
      {foot}
    </GridRate>
  )
}
function Poster() {
  const { mark, link } = useRateTap(film)
  return (
    <a href="/filme/tt9000301" {...link}>
      Cais 3, nota {mark ?? 'nenhuma'}
    </a>
  )
}

test('a Nota given in Explorar shows on the title and waits on the page of the film too', async () => {
  const router = createRouter({
    routeTree: createRootRoute({
      component: () => <Explorar person="iara" />,
    }),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  })
  await router.load()
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  await userEvent.click(screen.getByRole('link'))
  await rateFilm('4 de 5 estrelas')
  expect(screen.getByRole('link').textContent).toBe('Cais 3, nota 8')
  expect(screen.getByRole('button', { name: 'Pronto (1)' })).toBeTruthy()
  // Another tab takes it back.
  localStorage.removeItem('filmes-notas:iara')
  act(() => void window.dispatchEvent(new StorageEvent('storage')))
  expect(screen.getByRole('link').textContent).toBe('Cais 3, nota nenhuma')
  await userEvent.click(screen.getByRole('link'))
  await rateFilm('2 de 5 estrelas')
  cleanup()

  render((await page('iara')).app)
  expect(within(waiting()!).getByText('Cais 3')).toBeTruthy()
})

// Last: happy-dom keeps the spied setItem past restoreAllMocks.
test('a browser that keeps nothing still holds them while the page is open', async () => {
  vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
    throw new Error('blocked')
  })
  render((await page('iara')).app)
  await rateFilm('4 de 5 estrelas')
  expect(within(waiting()!).getByText('Cais 3')).toBeTruthy()
})
