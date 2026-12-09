// The address of the Listas a title is in (#1174).
import { expect, it } from 'vite-plus/test'
import { listsPage, titleListsPath } from './paths'

it('writes the page only after the first', () => {
  expect(titleListsPath('tt9000101', 'film')).toBe('/filme/tt9000101/listas')
  expect(titleListsPath('tt9050701', 'show', 3)).toBe(
    '/serie/tt9050701/listas?pagina=3',
  )
})

it('reads `?pagina=` as 1 and up', () => {
  expect(listsPage('2')).toBe(2)
  for (const other of [undefined, '', 'x', '0', '-1', '1.5'])
    expect(listsPage(other)).toBe(1)
})
