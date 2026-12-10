// @vitest-environment jsdom
// The Session link's "Quer um lembrete amanhã" (#583): "Quero" subscribes
// this browser for the link's Presente, "Agora não" hides it for the
// Session, and it never shows where it cannot or need not, against a
// stubbed `pushManager` and `fetch`.
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'
import type { SessionLinkView } from '#/platform/session-link'
import { reminderLink } from './push-client'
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

it('does not show while the server has no VAPID key', async () => {
  stubBrowser()
  const fetch = vi.fn<() => Promise<Response>>(
    async () => new Response(null, { status: 404 }),
  )
  vi.stubGlobal('fetch', fetch)
  render(<PushOffer link={LINK} />)
  await waitFor(() => expect(fetch).toHaveBeenCalledOnce())
  await act(async () => {})
  expect(screen.queryByText(COPY.title)).toBeNull()
})

it('says so when the key went away between the card and “Quero”', async () => {
  stubBrowser()
  render(<PushOffer link={LINK} />)
  const button = await yes()
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(null, { status: 404 })),
  )
  await userEvent.click(button)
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

it('says it failed when the server refuses the key or the browser the subscription', async () => {
  const { pushManager } = stubBrowser()
  pushManager.subscribe.mockRejectedValueOnce(new Error('AbortError'))
  render(<PushOffer link={LINK} />)
  await userEvent.click(await yes())
  expect((await screen.findByRole('alert')).textContent).toBe(
    COPY.failure.failed,
  )
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(null, { status: 500 })),
  )
  await userEvent.click(await yes())
  await waitFor(() =>
    expect(screen.getByRole('button', { name: COPY.yes })).toHaveProperty(
      'disabled',
      false,
    ),
  )
  expect(screen.getByRole('alert').textContent).toBe(COPY.failure.failed)
})

it('stays hidden when the server cannot say whose this browser is', async () => {
  stubBrowser({ endpoint: PHONE })
  const fetch = vi.fn<() => Promise<Response>>(
    async () => new Response(null, { status: 503 }),
  )
  vi.stubGlobal('fetch', fetch)
  render(<PushOffer link={LINK} />)
  await waitFor(() => expect(fetch).toHaveBeenCalledOnce())
  await act(async () => {})
  expect(screen.queryByText(COPY.title)).toBeNull()
})

const TEO = {
  person: 'teo',
  name: 'Teo',
  initial: 'T',
  color: 1,
  owner: false,
}
const film = (id: string, mine: 'yes' | 'no' | null) => ({
  position: 1,
  id,
  title: id,
  new: false,
  card: null,
  mine,
})
const VIEW: SessionLinkView = {
  session: LINK.sessao,
  version: 1,
  date: '2026-11-20',
  owner: 'Bruno',
  attendees: [TEO],
  selected: TEO,
  shelf: [],
  films: [film('tt1', 'yes'), film('tt2', 'no')],
  left: { no: [], seen: [] },
  questions: 0,
}

const TONIGHT = { film: 'tt1', title: 'tt1', reason: null, confirmed: false }

it('offers the reminder only with Hoje é este out and her Votos in', () => {
  // Her Votos are in, but Hoje é este is not out yet (#967).
  expect(reminderLink(VIEW, LINK.chave)).toBeNull()
  expect(reminderLink({ ...VIEW, tonight: TONIGHT }, LINK.chave)).toEqual(LINK)
  const unvoted = { ...VIEW, films: [film('tt1', null), film('tt2', null)] }
  expect(reminderLink({ ...unvoted, tonight: TONIGHT }, LINK.chave)).toBeNull()
  // A Dono confirmed the film: the Votos closed, so she can only rate it.
  const confirmed = { ...TONIGHT, confirmed: true }
  expect(reminderLink({ ...unvoted, tonight: confirmed }, LINK.chave)).toEqual(
    LINK,
  )
})

it('offers it on the swipe right after she sent, with Hoje é este out', () => {
  const waiting = { ...VIEW, films: [film('tt1', null)] }
  expect(reminderLink(waiting, LINK.chave, { sent: true })).toBeNull()
  expect(
    reminderLink({ ...waiting, tonight: TONIGHT }, LINK.chave, { sent: true }),
  ).toEqual(LINK)
})

it('offers it to no one the link did not choose', () => {
  expect(reminderLink(undefined, LINK.chave)).toBeNull()
  expect(reminderLink({ ...VIEW, selected: null }, LINK.chave)).toBeNull()
  expect(
    reminderLink({ ...VIEW, tonight: TONIGHT }, undefined, { sent: true }),
  ).toBeNull()
})
