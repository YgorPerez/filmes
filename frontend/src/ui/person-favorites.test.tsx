// @vitest-environment jsdom
// Favoritos on the Pessoa page (#660): the films in her order, and an
// editor whose every button posts the whole list as it would be after it.
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { FavoritesSlip } from './person-favorites'

afterEach(cleanup)

const FAVORITES = [
  { film: 'tt1', title: 'Cidade de Vidro', year: 2018 },
  { film: 'tt2', title: 'O Farol de Areia', year: null },
  { film: 'tt3', title: 'Maré Baixa', year: 2015 },
]

/** The `filmes` the form of the button named `name` posts. */
const posts = (name: string) => {
  const form = screen.getByRole('button', { name }).closest('form')!
  return new FormData(form).get('filmes')
}

describe('FavoritesSlip', () => {
  it('lists her films in her order', () => {
    render(<FavoritesSlip slug="iara" favorites={FAVORITES} own={false} />)
    const items = screen.getAllByRole('listitem').slice(0, 3)
    expect(items.map((li) => li.textContent)).toEqual([
      'Cidade de Vidro (2018)',
      'O Farol de Areia',
      'Maré Baixa (2015)',
    ])
  })

  it('moves a film up or down, or takes it out', () => {
    render(<FavoritesSlip slug="iara" favorites={FAVORITES} own open />)
    expect(posts('Subir Maré Baixa')).toBe('tt1,tt3,tt2')
    expect(posts('Descer Cidade de Vidro')).toBe('tt2,tt1,tt3')
    expect(posts('Tirar O Farol de Areia dos Favoritos')).toBe('tt1,tt3')
    expect(
      screen.queryByRole('button', { name: 'Subir Cidade de Vidro' }),
    ).toBeNull()
    expect(
      screen.queryByRole('button', { name: 'Descer Maré Baixa' }),
    ).toBeNull()
  })

  it('adds at the end while there is room, and says when there is none', () => {
    const { rerender } = render(
      <FavoritesSlip slug="iara" favorites={FAVORITES} own={false} open />,
    )
    expect(
      new FormData(
        screen.getByRole('form', {
          name: 'Acrescentar Favorito',
        }) as HTMLFormElement,
      ).get('filmes'),
    ).toBe('tt1,tt2,tt3')
    rerender(
      <FavoritesSlip
        slug="iara"
        favorites={[
          ...FAVORITES,
          { film: 'tt4', title: 'As Horas', year: 2021 },
        ]}
        own={false}
        open
      />,
    )
    expect(
      screen.queryByRole('form', { name: 'Acrescentar Favorito' }),
    ).toBeNull()
    expect(screen.getByText(/Já são 4 Favoritos/)).toBeTruthy()
  })
})
