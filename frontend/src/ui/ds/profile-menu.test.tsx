// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { expect, test, vi } from 'vite-plus/test'
import { facesKey, type MenuRead } from './profile-menu-props'

const arrival = vi.hoisted(() => ({
  first: false,
  module: Promise.withResolvers<void>(),
}))

vi.mock('./overlay-parts', async () => {
  if (arrival.first) {
    arrival.first = false
    await arrival.module.promise
    throw new Error('the module did not come')
  }
  return {
    LoadedPopover: ({
      children,
    }: {
      children: (close: () => void) => ReactNode
    }) => children(() => {}),
  }
})

test('a second activation refreshes faces read before the menu module failed', async () => {
  arrival.first = true
  vi.resetModules()
  const { ProfileMenu } = await import('./profile-menu')
  const client = new QueryClient()
  const read = (name: string) => ({
    households: [{ id: '1', name: 'Casa', faces: [{ person: '1', name }] }],
  })
  const load = vi
    .fn<() => Promise<MenuRead>>()
    .mockResolvedValueOnce(read('Before'))
    .mockResolvedValue(read('After'))
  const root = document.createElement('div')
  document.body.append(root)
  const react = createRoot(root)
  const failed = Promise.withResolvers<void>()
  const heard = () => failed.resolve()
  process.on('unhandledRejection', heard)
  try {
    react.render(
      <QueryClientProvider client={client}>
        <ProfileMenu
          viewers={[]}
          households={[]}
          load={load}
          change={async () => ({ error: 'falha' })}
        />
      </QueryClientProvider>,
    )
    await expect.poll(() => root.querySelector('button')).toBeTruthy()
    root.querySelector('button')!.click()
    await expect.poll(() => load).toHaveBeenCalledTimes(1)
    await expect.poll(() => client.isFetching()).toBe(0)
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    await act(async () => {
      arrival.module.resolve()
      await failed.promise
    })
    vi.unstubAllGlobals()
    root.querySelector('button')!.click()
    await expect
      .poll(() => root.textContent, { timeout: 5000 })
      .toContain('After')
    expect(load).toHaveBeenCalledTimes(2)
  } finally {
    vi.unstubAllGlobals()
    process.off('unhandledRejection', heard)
    react.unmount()
    root.remove()
    client.clear()
  }
})

test.each(['readAs', 'QueryClient'])(
  'changing %s while the module loads still refreshes the new faces',
  async (identity) => {
    vi.resetModules()
    const { ProfileMenu } = await import('./profile-menu')
    const client = new QueryClient()
    const next = identity === 'QueryClient' ? new QueryClient() : client
    const key = identity === 'QueryClient' ? 'first' : 'second'
    const read = (name: string) => ({
      households: [{ id: '1', name: 'Casa', faces: [{ person: '1', name }] }],
    })
    next.setQueryData(facesKey(key), read('Cached'))
    const root = document.createElement('div')
    document.body.append(root)
    const react = createRoot(root)
    const render = (id: string, current: QueryClient, readAs: string) =>
      flushSync(() =>
        react.render(
          <QueryClientProvider client={current}>
            <ProfileMenu
              viewers={[]}
              households={[]}
              readAs={readAs}
              load={async () => read(id)}
              change={async () => ({ error: 'falha' })}
            />
          </QueryClientProvider>,
        ),
      )
    try {
      render('first', client, 'first')
      root.querySelector('button')!.click()
      render('second', next, key)
      await expect.poll(() => root.textContent).toContain('second')
      expect(root.textContent).not.toContain('first')
    } finally {
      react.unmount()
      root.remove()
      client.clear()
      if (next !== client) next.clear()
    }
  },
)

test('a fast failure stays visible until the person retries', async () => {
  vi.resetModules()
  const { ProfileMenu } = await import('./profile-menu')
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  const load = vi
    .fn<() => Promise<MenuRead>>()
    .mockRejectedValueOnce(new Error('unavailable'))
    .mockResolvedValue({
      households: [
        { id: '1', name: 'Casa', faces: [{ person: '1', name: 'After' }] },
      ],
    })
  const root = document.createElement('div')
  document.body.append(root)
  const react = createRoot(root)
  try {
    flushSync(() =>
      react.render(
        <QueryClientProvider client={client}>
          <ProfileMenu
            viewers={[]}
            households={[]}
            load={load}
            change={async () => ({ error: 'falha' })}
          />
        </QueryClientProvider>,
      ),
    )
    root.querySelector('button')!.click()
    await expect.poll(() => root.textContent).toContain('Tentar de novo')
    expect(load).toHaveBeenCalledTimes(1)
    root.querySelector('button')!.click()
    await expect.poll(() => root.textContent).toContain('After')
    expect(load).toHaveBeenCalledTimes(2)
  } finally {
    react.unmount()
    root.remove()
    client.clear()
  }
})
