// @vitest-environment jsdom
// The Session link's "Quer um lembrete amanhã" (#583): "Quero" subscribes
// this browser for the link's Presente, "Agora não" hides it for the
// Session, and it never shows where it cannot or need not, against a
// stubbed `pushManager` and `fetch`.
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'
import { PushOffer } from './push-offer'
import { PUSH_OFFER as COPY } from './push-offer.copy'

const PHONE = 'https://push.example/phone'
const LINK = {
  sessao: '2026-11-20-teo',
  chave: 'k'.repeat(43),
  presente: 'teo',
}

/** A browser with push, already subscribed or not, and the server, which
 * says whether this browser is hers. */
function stubBrowser({
  permission = 'default' as NotificationPermission,
  endpoint = null as string | null,
  hers = false,
} = {}) {
  let subscription = endpoint
  const make = (at: string) => ({
    endpoint: at,
    toJSON: () => ({ endpoint: at, keys: { p256dh: 'BKey', auth: 'auth' } }),
  })
  const pushManager = {
    getSubscription: async () => subscription && make(subscription),
    subscribe: vi.fn<() => Promise<ReturnType<typeof make>>>(async () => {
      subscription = PHONE
      return make(PHONE)
    }),
  }
  vi.stubGlobal('PushManager', class {})
  const state = { permission }
  vi.stubGlobal('Notification', {
    get permission() {
      return state.permission
    },
    requestPermission: async () => {
      if (state.permission === 'default') state.permission = 'granted'
      return state.permission
    },
  })
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: { ready: Promise.resolve({ pushManager }) },
  })
  const posts: Array<Record<string, unknown>> = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/avisos/chave') return Response.json({ publicKey: 'BAEC' })
      const body = JSON.parse(init?.body as string) as Record<string, unknown>
      posts.push({ url, ...body })
      return Response.json({ subscribed: body.action === 'subscribe' || hers })
    }),
  )
  return { pushManager, posts, state }
}

const yes = () => screen.findByRole('button', { name: COPY.yes })

beforeEach(() => localStorage.clear())

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  Reflect.deleteProperty(navigator, 'serviceWorker')
})

it('subscribes this browser for the link’s Presente on “Quero”', async () => {
  const { pushManager, posts } = stubBrowser()
  render(<PushOffer link={LINK} />)
  await userEvent.click(await yes())
  expect((await screen.findByRole('status')).textContent).toBe(COPY.done)
  expect(pushManager.subscribe).toHaveBeenCalledOnce()
  expect(posts).toEqual([
    {
      url: '/participar/avisos',
      ...LINK,
      action: 'subscribe',
      subscription: { endpoint: PHONE, keys: { p256dh: 'BKey', auth: 'auth' } },
    },
  ])
})

it('asks the server whether a subscribed browser is already hers', async () => {
  const { posts } = stubBrowser({ endpoint: PHONE, hers: true })
  render(<PushOffer link={LINK} />)
  await waitFor(() =>
    expect(posts).toEqual([
      { url: '/participar/avisos', ...LINK, action: 'status', endpoint: PHONE },
    ]),
  )
  expect(screen.queryByRole('button', { name: COPY.yes })).toBeNull()
})

it('shows on a browser subscribed for someone else', async () => {
  stubBrowser({ endpoint: PHONE, hers: false })
  render(<PushOffer link={LINK} />)
  expect(await yes()).toBeTruthy()
})

it('hides for this Session on “Agora não”', async () => {
  stubBrowser()
  const { unmount } = render(<PushOffer link={LINK} />)
  await userEvent.click(await screen.findByRole('button', { name: COPY.later }))
  expect(screen.queryByText(COPY.title)).toBeNull()
  unmount()
  render(<PushOffer link={LINK} />)
  render(<PushOffer link={{ ...LINK, sessao: 'outra' }} />)
  expect(await screen.findAllByText(COPY.title)).toHaveLength(1)
})

it('hides once she refuses the permission, and when it was blocked', async () => {
  const { state } = stubBrowser()
  const { unmount } = render(<PushOffer link={LINK} />)
  const button = await yes()
  state.permission = 'denied'
  await userEvent.click(button)
  await waitFor(() => expect(screen.queryByText(COPY.title)).toBeNull())
  unmount()
  render(<PushOffer link={LINK} />)
  await act(async () => {})
  expect(screen.queryByText(COPY.title)).toBeNull()
})

it('says so when the server has no Avisos yet', async () => {
  stubBrowser()
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(null, { status: 404 })),
  )
  render(<PushOffer link={LINK} />)
  await userEvent.click(await yes())
  expect((await screen.findByRole('alert')).textContent).toBe(COPY.failure.off)
})

it('does not show where the browser has no push', async () => {
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: undefined,
  })
  const fetch = vi.fn<() => Promise<Response>>()
  vi.stubGlobal('fetch', fetch)
  render(<PushOffer link={LINK} />)
  await act(async () => {})
  expect(screen.queryByText(COPY.title)).toBeNull()
  expect(fetch).not.toHaveBeenCalled()
})
