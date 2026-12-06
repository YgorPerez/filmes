// @vitest-environment jsdom
// The home's Prateleiras (#654): one titled row of posters per shelf, each
// poster a link to the film's page; nothing while she has few Notas or no
// shelf came; a quiet row while they load.
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it } from 'vite-plus/test'
import type { HomeShelves } from '#/platform/shelves'
import { Shelves, ShelvesLoading } from './shelves'

afterEach(cleanup)

const SHELVES: HomeShelves = {
  hidden: false,
  shelves: [
    {
      key: 'for_you',
      title: 'Para você',
      films: [
        {
          id: 'tt9000601',
          title: 'Pequenos Milagres',
          year: 2019,
          poster: null,
        },
        { id: 'tt9000104', title: 'As Horas Lentas', year: 2021, poster: null },
      ],
    },
    {
      key: 'mood',
      title: 'Leve',
      films: [
        { id: 'tt9000102', title: 'Maré Baixa', year: 2015, poster: null },
      ],
    },
  ],
}

it('draws each shelf as a titled row whose posters open the film page', () => {
  render(<Shelves shelves={SHELVES} />)

  const forYou = screen.getByRole('region', { name: 'Para você' })
  const links = within(forYou).getAllByRole('link')
  expect(links.map((a) => a.getAttribute('href'))).toEqual([
    '/filme/tt9000601',
    '/filme/tt9000104',
  ])
  expect(
    within(forYou).getByRole('link', { name: /^Pequenos Milagres\s*2019$/ }),
  ).toBe(links[0])
  expect(screen.getByRole('region', { name: 'Leve' })).toBeTruthy()
})

it('draws nothing while she has few Notas, or when no shelf came', () => {
  const { container, rerender } = render(
    <Shelves shelves={{ hidden: true, shelves: [] }} />,
  )
  expect(container.innerHTML).toBe('')
  rerender(<Shelves shelves={{ hidden: false, shelves: [] }} />)
  expect(container.innerHTML).toBe('')
})

it('says the shelves are on their way while they load', () => {
  render(<ShelvesLoading />)

  expect(screen.getByRole('status').textContent).toBe('Separando os filmes…')
})
