// @vitest-environment jsdom
// Meu gosto's "Avisos neste aparelho" (#582): the switch for this browser,
// her devices with "Tirar" and the Aviso kinds, against a stubbed
// `pushManager` and `fetch`.
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'
import type { PushSettingsView } from '#/platform/push'
import { nextKinds } from './push-client'
import { PushSettings, PushSettingsPanel } from './push-settings'
import { PUSH_SETTINGS as COPY } from './push-settings.copy'

const PHONE = 'https://push.example/phone'
const LAPTOP = 'https://push.example/laptop'

const device = (endpoint: string, name: string) => ({
  endpoint,
  device: name,
  createdOn: '2026-11-20',
  kinds: null,
})

const NONE: PushSettingsView = {
  ready: true,
  kinds: ['reminder'],
  devices: [],
}
const BOTH: PushSettingsView = {
  ready: true,
  kinds: ['reminder'],
  devices: [
    device(PHONE, 'Chrome no Android'),
    device(LAPTOP, 'Firefox no Windows'),
  ],
}

const noop = () => {}
const panel = {
  view: NONE,
  endpoint: null,
  busy: false,
  failure: null,
  onSwitch: noop,
  onRemove: noop,
  onKinds: noop,
}

/** A browser with push: its subscription, the permission it answers, and
 * the server's answers to the posts. */
function stubBrowser(permission: NotificationPermission = 'default') {
  let subscription: { endpoint: string } | null = null
  const make = (endpoint: string) => ({
    endpoint,
    toJSON: () => ({ endpoint, keys: { p256dh: 'BKey', auth: 'auth' } }),
    unsubscribe: async () => {
      subscription = null
      return true
    },
  })
  const pushManager = {
    getSubscription: async () => subscription && make(subscription.endpoint),
    subscribe: vi.fn<() => Promise<ReturnType<typeof make>>>(async () => {
      subscription = { endpoint: PHONE }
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
  const posts: unknown[] = []
  let devices: PushSettingsView['devices'] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/avisos/chave') return Response.json({ publicKey: 'BAEC' })
      const body = JSON.parse(init?.body as string) as Record<string, unknown>
      posts.push(body)
      if (body.action === 'subscribe')
        devices = [...devices, device(PHONE, 'Chrome no Android')]
      if (body.action === 'unsubscribe')
        devices = devices.filter((d) => d.endpoint !== body.endpoint)
      return Response.json({ ready: true, kinds: ['reminder'], devices })
    }),
  )
  return { pushManager, posts, state }
}

beforeEach(() => {
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: undefined,
  })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  // jsdom has no service worker; take the stub away.
  Reflect.deleteProperty(navigator, 'serviceWorker')
})

it('says how to get push on an iPhone, and how to undo a block', () => {
  const { rerender } = render(<PushSettingsPanel {...panel} here="install" />)
  expect(screen.getByRole('alert').textContent).toBe(COPY.install)
  expect(screen.queryByRole('switch')).toBeNull()
  rerender(<PushSettingsPanel {...panel} here="denied" />)
  expect(screen.getByRole('alert').textContent).toBe(COPY.denied)
  rerender(<PushSettingsPanel {...panel} here="unsupported" />)
  expect(screen.getByRole('alert').textContent).toBe(COPY.unsupported)
})

it('without the server’s VAPID key, the switch is off and says so before any tap', () => {
  render(
    <PushSettingsPanel
      {...panel}
      here="off"
      view={{ ...NONE, ready: false }}
    />,
  )
  const toggle = screen.getByRole('switch')
  expect(toggle).toHaveProperty('disabled', true)
  expect(toggle.getAttribute('aria-checked')).toBe('false')
  expect(screen.getByRole('status').textContent).toBe(COPY.state.unready)
})

it('a kind with no name on the page shows as the engine calls it', () => {
  render(
    <PushSettingsPanel
      {...panel}
      view={{
        ready: true,
        kinds: ['someday'],
        devices: [device(PHONE, 'Chrome no Android')],
      }}
      here="on"
      endpoint={PHONE}
    />,
  )
  expect(screen.getByRole('checkbox', { name: 'someday' })).toBeTruthy()
})

it('lists her devices, this one named, with Tirar and the kinds', async () => {
  const onKinds = vi.fn<(endpoint: string, kinds: string[] | null) => void>()
  const onRemove = vi.fn<(endpoint: string) => void>()
  render(
    <PushSettingsPanel
      {...panel}
      view={BOTH}
      here="on"
      endpoint={PHONE}
      onKinds={onKinds}
      onRemove={onRemove}
    />,
  )
  expect(
    screen
      .getByRole('switch', { name: COPY.switch })
      .getAttribute('aria-checked'),
  ).toBe('true')
  expect(screen.getByText(`Chrome no Android (${COPY.here})`)).toBeTruthy()
  const reminders = screen.getAllByRole('checkbox', {
    name: COPY.kinds.reminder,
  })
  expect(reminders).toHaveLength(2)
  expect((reminders[1] as HTMLInputElement).checked).toBe(true)
  await userEvent.click(reminders[1]!)
  expect(onKinds).toHaveBeenCalledWith(LAPTOP, [])
  await userEvent.click(
    screen.getByRole('button', {
      name: COPY.removeLabel('Firefox no Windows'),
    }),
  )
  expect(onRemove).toHaveBeenCalledWith(LAPTOP)
})

it('ticks every kind there is as null, so a later kind comes too', () => {
  const all = ['reminder', 'invite']
  expect(nextKinds(all, null, 'invite', false)).toEqual(['reminder'])
  expect(nextKinds(all, ['reminder'], 'invite', true)).toBeNull()
  expect(nextKinds(all, ['reminder'], 'reminder', false)).toEqual([])
})

it('turns push on for this browser and off again', async () => {
  const { pushManager, posts } = stubBrowser()
  render(<PushSettings initial={NONE} />)
  const toggle = await screen.findByRole('switch', { name: COPY.switch })
  await waitFor(() => expect(toggle.hasAttribute('disabled')).toBe(false))
  expect(screen.getByText(COPY.none)).toBeTruthy()

  await userEvent.click(toggle)
  await waitFor(() => expect(toggle.getAttribute('aria-checked')).toBe('true'))
  expect(pushManager.subscribe).toHaveBeenCalledOnce()
  expect(posts[0]).toEqual({
    action: 'subscribe',
    subscription: { endpoint: PHONE, keys: { p256dh: 'BKey', auth: 'auth' } },
  })
  expect(screen.getByText(`Chrome no Android (${COPY.here})`)).toBeTruthy()

  await userEvent.click(toggle)
  await waitFor(() => expect(toggle.getAttribute('aria-checked')).toBe('false'))
  expect(posts[1]).toEqual({ action: 'unsubscribe', endpoint: PHONE })
  expect(screen.getByText(COPY.none)).toBeTruthy()
})

it('says it is blocked when she refuses the permission', async () => {
  const { state } = stubBrowser()
  render(<PushSettings initial={NONE} />)
  const toggle = await screen.findByRole('switch', { name: COPY.switch })
  await waitFor(() => expect(toggle.hasAttribute('disabled')).toBe(false))
  state.permission = 'denied'
  await userEvent.click(toggle)
  expect((await screen.findByRole('alert')).textContent).toBe(COPY.denied)
})

it('tells an iPhone in Safari to install the app first', async () => {
  vi.stubGlobal('navigator', {
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
    maxTouchPoints: 5,
  })
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  render(<PushSettings initial={NONE} />)
  expect((await screen.findByRole('alert')).textContent).toBe(COPY.install)
})

it('says so when her devices could not be read', () => {
  render(<PushSettings initial={null} />)
  expect(screen.getByRole('alert').textContent).toBe(COPY.unavailable)
})

it('says so when the server has no VAPID key yet', async () => {
  stubBrowser()
  const answer = vi.mocked(fetch)
  const server = answer.getMockImplementation()!
  answer.mockImplementation(async (url, init) =>
    url === '/avisos/chave'
      ? new Response('', { status: 404 })
      : server(url, init),
  )
  render(<PushSettings initial={NONE} />)
  const toggle = await screen.findByRole('switch', { name: COPY.switch })
  await waitFor(() => expect(toggle.hasAttribute('disabled')).toBe(false))
  await userEvent.click(toggle)
  expect((await screen.findByRole('alert')).textContent).toBe(COPY.failure.off)
  expect(toggle.getAttribute('aria-checked')).toBe('false')
})

it('says a browser without push cannot take Avisos', async () => {
  vi.stubGlobal('navigator', {
    userAgent: 'Mozilla/5.0 (X11; Linux x86_64) Firefox/120.0',
    maxTouchPoints: 0,
  })
  render(<PushSettings initial={NONE} />)
  expect((await screen.findByRole('alert')).textContent).toBe(COPY.unsupported)
})

it('takes another of her devices out of the list', async () => {
  const { posts } = stubBrowser()
  render(<PushSettings initial={BOTH} />)
  await userEvent.click(
    await screen.findByRole('button', {
      name: COPY.removeLabel('Firefox no Windows'),
    }),
  )
  await waitFor(() =>
    expect(posts).toEqual([{ action: 'unsubscribe', endpoint: LAPTOP }]),
  )
})

it('says it failed when the server refuses the change', async () => {
  stubBrowser()
  render(<PushSettings initial={NONE} />)
  const toggle = await screen.findByRole('switch', { name: COPY.switch })
  await waitFor(() => expect(toggle.hasAttribute('disabled')).toBe(false))
  const fetch = vi.fn<(url: string) => Promise<Response>>(async (url) =>
    url === '/avisos/chave'
      ? Response.json({ publicKey: 'BAEC' })
      : new Response(null, { status: 500 }),
  )
  vi.stubGlobal('fetch', fetch)
  await userEvent.click(toggle)
  expect((await screen.findByRole('alert')).textContent).toBe(
    COPY.failure.failed,
  )
  // The server did not store it: this browser is still not on her list.
  expect(toggle.getAttribute('aria-checked')).toBe('false')
})

it('tells an iPad, which says it is a Mac, to install the app first', async () => {
  vi.stubGlobal('navigator', {
    userAgent:
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15',
    maxTouchPoints: 5,
  })
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  render(<PushSettings initial={NONE} />)
  expect((await screen.findByRole('alert')).textContent).toBe(COPY.install)
})

it('says it failed when this browser already dropped its subscription', async () => {
  const { pushManager } = stubBrowser('granted')
  await pushManager.subscribe()
  render(
    <PushSettings
      initial={{ ...NONE, devices: [device(PHONE, 'Chrome no Android')] }}
    />,
  )
  const remove = await screen.findByRole('button', {
    name: COPY.removeLabel('Chrome no Android'),
  })
  await waitFor(() =>
    expect(screen.getByText(`Chrome no Android (${COPY.here})`)).toBeTruthy(),
  )
  pushManager.getSubscription = async () => null
  await userEvent.click(remove)
  expect((await screen.findByRole('alert')).textContent).toBe(
    COPY.failure.failed,
  )
})
