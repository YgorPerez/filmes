// @vitest-environment happy-dom
// The hook that sends the app's links through the router (#995): which
// clicks it takes, what it reads ahead and when, and the way back that goes
// back in the history (#1039). Over the app's real route tree; the router's
// moves are spies.
import { cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'
import { getRouter } from '#/router'

const real = getRouter()
const fake = vi.hoisted(() => ({
  router: {} as Record<string, unknown>,
  back: false,
}))

vi.mock('@tanstack/react-router', async (original) => ({
  ...(await original<typeof import('@tanstack/react-router')>()),
  useRouter: () => fake.router,
}))
vi.mock('./came-from', () => ({ goesBack: () => fake.back }))

const { useClientLinks } = await import('./client-links')

type Move = (to: { to?: string; href: string }) => Promise<void>
let navigate: ReturnType<typeof vi.fn<Move>>
let preload: ReturnType<typeof vi.fn<Move>>
let back: ReturnType<typeof vi.fn<() => void>>

beforeEach(() => {
  vi.useFakeTimers()
  fake.back = false
  navigate = vi.fn<Move>(() => Promise.resolve())
  preload = vi.fn<Move>(() => Promise.reject(new Error('offline')))
  back = vi.fn<() => void>()
  fake.router = {
    getMatchedRoutes: real.getMatchedRoutes.bind(real),
    options: real.options,
    navigate,
    preloadRoute: preload,
    history: { back },
  }
  window.history.replaceState(null, '', '/sessoes')
})

afterEach(() => {
  cleanup()
  document.body.innerHTML = ''
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function Links() {
  useClientLinks()
  return (
    <>
      <nav>
        <a href="/explorar">Galeria</a>
      </nav>
      <a href="/filme/tt9000101" data-back="">
        Voltar
      </a>
      <a href="https://www.themoviedb.org/">TMDB</a>
      <a href="/u/bruno" data-preload="">
        <span>Bruno</span>
      </a>
    </>
  )
}

const link = (name: string) =>
  [...document.querySelectorAll('a')].find((a) => a.textContent === name)!

const click = (target: Element, init: MouseEventInit = {}) =>
  target.dispatchEvent(
    new MouseEvent('click', { bubbles: true, cancelable: true, ...init }),
  )

it('opens an app link through the router, and leaves the rest to the browser', () => {
  render(<Links />)
  expect(click(link('Galeria'))).toBe(false)
  expect(navigate).toHaveBeenCalledWith({ href: '/explorar' })

  navigate.mockClear()
  expect(click(link('TMDB'))).toBe(true)
  for (const init of [
    { ctrlKey: true },
    { metaKey: true },
    { shiftKey: true },
    { altKey: true },
    { button: 1 },
  ])
    click(link('Galeria'), init)
  // A click someone already took.
  const taken = new MouseEvent('click', { bubbles: true, cancelable: true })
  taken.preventDefault()
  link('Galeria').dispatchEvent(taken)
  // A click on no link at all.
  click(document.body)
  expect(navigate).not.toHaveBeenCalled()
})

it('goes back in the history when the way back is the page right before', () => {
  render(<Links />)
  click(link('Voltar'))
  expect(navigate).toHaveBeenCalledWith({ href: '/filme/tt9000101' })
  expect(back).not.toHaveBeenCalled()
  fake.back = true
  click(link('Voltar'))
  expect(back).toHaveBeenCalledOnce()
})

it('reads a page ahead as the finger goes down and as the mouse rests on its link', async () => {
  render(<Links />)
  const inner = link('Bruno').querySelector('span')!
  inner.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
  expect(preload).toHaveBeenCalledWith({ to: '/', href: '/u/bruno' })
  // A finger passing over reads nothing; the mouse, after it rests.
  preload.mockClear()
  inner.dispatchEvent(
    new PointerEvent('pointerover', { bubbles: true, pointerType: 'touch' }),
  )
  inner.dispatchEvent(
    new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' }),
  )
  inner.dispatchEvent(new PointerEvent('pointerout', { bubbles: true }))
  await vi.advanceTimersByTimeAsync(100)
  expect(preload).not.toHaveBeenCalled()
  inner.dispatchEvent(
    new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' }),
  )
  await vi.advanceTimersByTimeAsync(100)
  expect(preload).toHaveBeenCalledWith({ to: '/', href: '/u/bruno' })
  // Over no link, nothing waits.
  preload.mockClear()
  document.body.dispatchEvent(
    new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' }),
  )
  await vi.advanceTimersByTimeAsync(100)
  expect(preload).not.toHaveBeenCalled()
})

it('does not preload nav or viewport links on render or idle without pointer intent', async () => {
  const observer = vi.fn<() => void>()
  vi.stubGlobal('IntersectionObserver', observer)
  const { unmount } = render(<Links />)
  await vi.advanceTimersByTimeAsync(2500)
  expect(observer).not.toHaveBeenCalled()
  expect(preload).not.toHaveBeenCalled()
  unmount()
})
