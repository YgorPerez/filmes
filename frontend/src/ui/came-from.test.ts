// Where she came from (#1039): what a move from one history entry to the
// next records, and what a move back finds.
import { expect, it } from 'vite-plus/test'
import { entryFor, type CameFrom } from './came-from'

const at = (href: string, key: string, index: number) => ({
  href,
  pathname: href.split('?')[0]!,
  state: { __TSR_key: key, __TSR_index: index },
})

const HERE = { title: 'Galeria · filmes', tab: 'explore' as const }

it('a push records the page she left, by its name and its tab', () => {
  expect(
    entryFor(
      at('/galeria?x=1', 'a', 1),
      at('/filme/tt1', 'b', 2),
      new Map(),
      HERE,
    ),
  ).toEqual({
    href: '/galeria?x=1',
    title: 'Galeria',
    tab: 'explore',
    direct: true,
  })
})

it('a move to an entry it knows finds what it recorded', () => {
  const known: CameFrom = {
    href: '/',
    title: 'Hoje',
    tab: 'today',
    direct: true,
  }
  expect(
    entryFor(
      at('/nome/Q1', 'c', 3),
      at('/filme/tt1', 'b', 2),
      new Map([['b', known]]),
      HERE,
    ),
  ).toBe(known)
})

it('back to an entry it never saw is no way in', () => {
  expect(
    entryFor(at('/filme/tt1', 'b', 2), at('/galeria', 'a', 1), new Map(), HERE),
  ).toBeNull()
})

it('the same page with another query keeps the way in, back in one step only when replaced', () => {
  const known = new Map<string, CameFrom>([
    ['b', { href: '/', title: 'Hoje', tab: 'today', direct: true }],
  ])
  expect(
    entryFor(at('/galeria', 'b', 2), at('/galeria?y=1', 'c', 2), known, HERE),
  ).toMatchObject({ href: '/', direct: true })
  expect(
    entryFor(at('/galeria', 'b', 2), at('/galeria?y=1', 'd', 3), known, HERE),
  ).toMatchObject({ href: '/', direct: false })
})

it('the first page has none', () => {
  expect(entryFor(undefined, at('/', 'a', 0), new Map(), HERE)).toBeNull()
})
