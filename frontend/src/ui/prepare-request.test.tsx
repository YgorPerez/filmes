// @vitest-environment happy-dom
// O que assistir? prepares the request it holds ahead of Recomendar (#1583,
// #4542): when, how many times, and that both send the same request. The
// server is a `fetch` of the test's, over a clock it moves.
import './mutation.fixture'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { ComponentProps } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'
import { parseSessionRequest } from '#/content/request-form'
import { requestInput } from '#/content/session-mutations'
import { MODEL } from './billboard.fixture'
import { NewSession } from './new-session'
import {
  LISTS,
  MOODS,
  PEOPLE,
  POPULAR_TAGS,
} from './screens/session-samples.fixture'

const PREPARE = '/sessoes/nova/preparar'
const RECOMMEND = '/sessoes/nova/enviar'

type Post = {
  form: FormData
  signal: AbortSignal | undefined
  answer: (body?: object) => void
  fail: () => void
}
let posts: Record<string, Post[]>

const prepared = () => posts[PREPARE] ?? []
const recommended = () => posts[RECOMMEND] ?? []

/** The request as the server's parser gives it to the engine. */
const engineRequest = ({ form }: Post) =>
  JSON.stringify(parseSessionRequest(requestInput.read(form)))

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))

let visibility: DocumentVisibilityState
const show = async (state: DocumentVisibilityState) => {
  visibility = state
  await act(async () => {
    document.dispatchEvent(new Event('visibilitychange'))
  })
}

beforeEach(() => {
  vi.useFakeTimers()
  localStorage.clear()
  posts = {}
  visibility = 'visible'
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(
    () => visibility,
  )
  vi.stubGlobal(
    'fetch',
    (url: string, init?: { body?: FormData; signal?: AbortSignal }) =>
      new Promise<Response>((resolve, reject) => {
        const { pathname } = new URL(url, 'https://finder.test')
        ;(posts[pathname] ??= []).push({
          form: init?.body as FormData,
          signal: init?.signal,
          answer: (body) =>
            resolve(
              body ? Response.json(body) : new Response(null, { status: 204 }),
            ),
          fail: () => reject(new TypeError('Failed to fetch')),
        })
        init?.signal?.addEventListener('abort', () =>
          reject(new DOMException('Aborted', 'AbortError')),
        )
      }),
  )
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

async function openPage(
  props: Partial<ComponentProps<typeof NewSession>> = {},
) {
  const root = createRootRoute()
  const router = createRouter({
    routeTree: root.addChildren([
      createRoute({
        getParentRoute: () => root,
        path: '/sessoes/nova',
        component: () => (
          <NewSession
            options={{
              people: PEOPLE,
              moods: MOODS,
              noMoods: ['tenso'],
              presets: [],
              sliders: MODEL.panelSliders,
              popularTags: POPULAR_TAGS,
              lists: LISTS,
              today: null,
            }}
            draft={null}
            {...props}
          />
        ),
      }),
    ]),
    history: createMemoryHistory({ initialEntries: ['/sessoes/nova'] }),
  })
  await router.load()
  const page = render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router as never} />
    </QueryClientProvider>,
  )
  await pass(0)
  return { leave: page.unmount }
}

const recommend = async () => {
  fireEvent.click(screen.getAllByRole('button', { name: 'Recomendar' })[0]!)
  await pass(0)
}
const choose = async (kind: string) => {
  fireEvent.click(screen.getByRole('radio', { name: kind }))
  await pass(0)
}
const last = (of: Post[]) => engineRequest(of.at(-1)!)

it('prepares the untouched form once, before the press seen at 1.3 s, as Recomendar sends it', async () => {
  await openPage()
  expect(prepared()).toHaveLength(0)

  await pass(1300)
  await recommend()

  expect(prepared()).toHaveLength(1)
  expect(last(prepared())).toBe(last(recommended()))
  expect(last(prepared())).toContain('"attendees":["bruno"]')
  prepared()[0]!.answer()
  await pass(60_000)
  expect(prepared()).toHaveLength(1)
})

it('prepares the draft put back as the form it opened with', async () => {
  const { leave } = await openPage()
  await choose('Série')
  leave()

  await openPage()
  await pass(1300)
  await recommend()

  expect(prepared()).toHaveLength(1)
  expect(last(prepared())).toContain('"kind":"show"')
  expect(last(prepared())).toBe(last(recommended()))
})

it('gives up the older request on a change, and prepares the one that rests', async () => {
  await openPage()
  await pass(1300)

  await choose('Série')
  expect(prepared()[0]!.signal?.aborted).toBe(true)
  await pass(1300)
  expect(prepared()).toHaveLength(1)
  await pass(1300)
  await recommend()

  expect(prepared()).toHaveLength(2)
  expect(last(prepared())).not.toBe(engineRequest(prepared()[0]!))
  expect(last(prepared())).toBe(last(recommended()))
})

it('prepares three requests a visit, the untouched one too', async () => {
  await openPage()
  await pass(1300)
  for (const kind of ['Série', 'Filme', 'Série', 'Filme', 'Série']) {
    await choose(kind)
    await pass(10_000)
  }

  expect(prepared()).toHaveLength(3)
})

it('prepares nothing while the page is hidden, and starts once it is seen', async () => {
  visibility = 'hidden'
  await openPage()
  await pass(10_000)
  expect(prepared()).toHaveLength(0)

  await show('visible')
  await pass(1300)
  expect(prepared()).toHaveLength(1)

  await show('hidden')
  expect(prepared()[0]!.signal?.aborted).toBe(true)
  await pass(10_000)
  expect(prepared()).toHaveLength(1)
})

it('asks again for nothing when she comes back to a request already prepared', async () => {
  await openPage()
  await pass(1300)
  prepared()[0]!.answer()
  await pass(0)

  await show('hidden')
  await show('visible')
  await pass(10_000)

  expect(prepared()).toHaveLength(1)
})

it('prepares nothing once she left, and gives up what ran', async () => {
  const first = await openPage()
  first.leave()
  await pass(10_000)
  expect(prepared()).toHaveLength(0)

  const second = await openPage()
  await pass(1300)
  second.leave()
  expect(prepared()[0]!.signal?.aborted).toBe(true)
})

it('keeps the preparation Recomendar waits for, and starts none after the press', async () => {
  await openPage()
  await pass(1300)
  await recommend()
  await show('hidden')
  await show('visible')
  await choose('Série')
  await pass(10_000)

  expect(prepared()).toHaveLength(1)
  expect(prepared()[0]!.signal?.aborted).toBe(false)
})

it('starts none after a press that came first, nor once her Sessão opened', async () => {
  await openPage()
  await recommend()
  await pass(10_000)
  expect(prepared()).toHaveLength(0)

  recommended()[0]!.answer({ to: '/sessoes/2026-11-20-iara?feito=aberta' })
  await pass(10_000)
  expect(prepared()).toHaveLength(0)
})

it('shows nothing of a preparation, done or failed, and Recomendar still goes', async () => {
  for (const end of ['answer', 'fail'] as const) {
    posts = {}
    const { leave } = await openPage()
    const kind = screen.getByRole('radio', { name: 'Filme' })
    kind.focus()
    const drawn = document.body.innerHTML

    await pass(1300)
    expect(document.body.innerHTML).toBe(drawn)
    prepared()[0]![end]()
    await pass(1300)

    expect(document.body.innerHTML).toBe(drawn)
    expect(document.activeElement).toBe(kind)
    await recommend()
    expect(recommended()).toHaveLength(1)
    leave()
  }
})
