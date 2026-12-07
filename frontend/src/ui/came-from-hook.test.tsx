// @vitest-environment happy-dom
// Where she came from (#1039), as the root follows the router: the entry a
// move records and keeps in the tab's session, the way back it gives a
// page, and whether that way back may go back in the history. The router
// is a stand-in that only says its moves.
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vite-plus/test'

type Move = {
  hrefChanged: boolean
  fromLocation?: Location
  toLocation: Location
}
type Location = {
  href: string
  pathname: string
  state: { __TSR_key?: string; __TSR_index?: number }
}

const fake = vi.hoisted(() => ({
  router: {} as Record<string, unknown>,
}))
vi.mock('@tanstack/react-router', () => ({ useRouter: () => fake.router }))

const at = (href: string, key?: string, index?: number): Location => ({
  href,
  pathname: href.split('?')[0]!,
  state: {
    ...(key !== undefined && { __TSR_key: key }),
    ...(index !== undefined && { __TSR_index: index }),
  },
})

let move: (event: Move) => void = () => {}
/** A fresh module (its trail and its entry) over a router that starts at
 * `first`. */
async function start(first: Location) {
  vi.resetModules()
  fake.router = {
    state: { location: first },
    subscribe: (_event: string, listener: (event: Move) => void) => {
      move = listener
      return () => {}
    },
  }
  const module = await import('./came-from')
  const seen: ReturnType<typeof module.useBack>[] = []
  function Root() {
    module.useTrackCameFrom()
    seen.push(module.useBack({ href: '/explorar', label: 'Explorar' }))
    return null
  }
  render(<Root />)
  return { ...module, last: () => seen.at(-1) }
}

afterEach(() => {
  cleanup()
  sessionStorage.clear()
  document.title = ''
  document.body.innerHTML = ''
})

it('records the page she left by its title and the tab lit there, and keeps it for a reload', async () => {
  const page = await start(at('/galeria', 'a', 1))
  expect(page.last()).toEqual({ href: '/explorar', label: 'Explorar' })
  document.title = 'Galeria · filmes'
  document.body.innerHTML =
    '<nav><a data-tab="explore" aria-current="page" href="/explorar">Explorar</a></nav>'
  act(() =>
    move({
      hrefChanged: true,
      fromLocation: at('/galeria?genero=Drama', 'a', 1),
      toLocation: at('/filme/tt1', 'b', 2),
    }),
  )
  expect(page.last()).toEqual({
    href: '/galeria?genero=Drama',
    label: 'Galeria',
  })
  expect(page.goesBack('/galeria?genero=Drama')).toBe(true)
  expect(page.goesBack('/galeria')).toBe(false)

  // A reload of the same entry finds it in the tab's session.
  const reloaded = await start(at('/filme/tt1', 'b', 2))
  expect(reloaded.last()).toEqual({
    href: '/galeria?genero=Drama',
    label: 'Galeria',
  })
})

it('gives the page’s own way back when she came from it, from a page with no name, or from nowhere known', async () => {
  const page = await start(at('/nome/Q1'))
  // A move that only changes the part, and one from a page with no name:
  // the title is "filmes", and no tab is lit.
  act(() => move({ hrefChanged: false, toLocation: at('/nome/Q1#x') }))
  document.title = 'filmes'
  act(() =>
    move({
      hrefChanged: true,
      fromLocation: at('/'),
      toLocation: at('/nome/Q1'),
    }),
  )
  expect(page.last()).toEqual({ href: '/explorar', label: 'Explorar' })
  // From the page the way back goes to anyway.
  document.title = 'Explorar · filmes'
  act(() =>
    move({
      hrefChanged: true,
      fromLocation: at('/explorar?x=1', 'e', 1),
      toLocation: at('/nome/Q1', 'f', 2),
    }),
  )
  expect(page.last()).toEqual({ href: '/explorar', label: 'Explorar' })
  // Back to an entry it never saw.
  act(() =>
    move({
      hrefChanged: true,
      fromLocation: at('/nome/Q1', 'f', 2),
      toLocation: at('/explorar', 'g', 1),
    }),
  )
  expect(page.last()).toEqual({ href: '/explorar', label: 'Explorar' })
  expect(page.goesBack('/explorar')).toBe(false)
})

it('lives in memory when the session’s storage holds something else or is blocked', async () => {
  sessionStorage.setItem('filmes-came-from', '{"not":"a list"}')
  expect((await start(at('/', 'a', 0))).last()).toEqual({
    href: '/explorar',
    label: 'Explorar',
  })
  sessionStorage.setItem('filmes-came-from', 'not json')
  expect((await start(at('/', 'a', 0))).last()).toEqual({
    href: '/explorar',
    label: 'Explorar',
  })

  const blocked = vi
    .spyOn(Storage.prototype, 'setItem')
    .mockImplementation(() => {
      throw new Error('blocked')
    })
  try {
    const page = await start(at('/galeria', 'a', 1))
    document.title = 'Galeria · filmes'
    act(() =>
      move({
        hrefChanged: true,
        fromLocation: at('/galeria', 'a', 1),
        toLocation: at('/filme/tt1', 'b', 2),
      }),
    )
    expect(page.last()).toEqual({ href: '/galeria', label: 'Galeria' })
  } finally {
    blocked.mockRestore()
  }
})
