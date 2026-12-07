// @vitest-environment jsdom
// The Listas (#596): the public page, the shelf, `/listas` and the editor,
// whose order changes in place with the JavaScript and posts as it stands.
import { cleanup, render, screen } from '@testing-library/react'
import type { FilmListJson } from '@filmes/engine'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { FilmListScreen, ListShelf } from './film-list'
import { MyListsScreen } from './film-lists'

vi.mock('./kit/film-search', () => ({
  searchFilms: (query: string) =>
    Promise.resolve({
      query,
      found: {
        query,
        films: [
          {
            id: 'tt9000101',
            title: 'O Farol de Areia',
            year: 2012,
            votes: 1000,
            rating: 7.5,
            directors: [],
            brTitle: null,
            originalTitle: null,
            exact: false,
          },
        ],
        people: [],
        genres: [],
        series: [],
        shows: [],
      },
    }),
}))

afterEach(cleanup)

const LIST: FilmListJson = {
  id: 'faróis-1',
  owner: 'ana',
  title: 'Faróis',
  description: 'Os do mar.',
  ranked: true,
  visibility: 'public',
  createdOn: '2026-11-20',
  editedOn: '2026-11-20',
  clonedFrom: null,
  items: [
    {
      film: 'tt9000101',
      title: 'O Farol de Areia',
      year: 2012,
      note: 'O mar.',
    },
    { film: 'tt9000102', title: 'Maré Baixa', year: 2015, note: null },
    { film: 'tt9000103', title: 'Quermesse', year: null, note: null },
  ],
}

describe('FilmListScreen', () => {
  it('shows the films in her order, numbered, with her notes and her name', () => {
    render(
      <FilmListScreen
        list={LIST}
        name="Ana"
        covers={{ tt9000101: 'https://img/1.jpg' }}
        viewer="visitor"
      />,
    )
    expect(
      screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent),
    ).toEqual([
      '1ºO Farol de Areia (2012)',
      '2ºMaré Baixa (2015)',
      '3ºQuermesse',
    ])
    expect(screen.getByText('O mar.')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Ana' }).getAttribute('href')).toBe(
      '/u/ana',
    )
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.queryByRole('link', { name: 'Editar esta Lista' })).toBeNull()
  })

  it('lets another Pessoa copy it, and her edit it', () => {
    const { container, rerender } = render(
      <FilmListScreen
        list={{ ...LIST, ranked: false }}
        name="Ana"
        covers={{}}
        viewer="other"
      />,
    )
    expect(screen.getByRole('button', { name: 'Copiar para mim' })).toBeTruthy()
    expect(
      container.querySelector<HTMLInputElement>('input[name=id]')?.value,
    ).toBe('faróis-1')
    expect(screen.queryByText('1º')).toBeNull()
    rerender(
      <FilmListScreen
        list={{ ...LIST, items: [], visibility: 'private' }}
        name="Ana"
        covers={{}}
        viewer="owner"
      />,
    )
    expect(
      screen
        .getByRole('link', { name: 'Editar esta Lista' })
        .getAttribute('href'),
    ).toBe('/listas/far%C3%B3is-1')
    expect(screen.getByText('Nenhum filme nesta Lista ainda.')).toBeTruthy()
    expect(screen.getByText('privada')).toBeTruthy()
  })
})

describe('ListShelf and MyListsScreen', () => {
  it('links each Lista, and says when there is none', () => {
    const { rerender } = render(
      <ListShelf
        lists={[LIST]}
        href={(l) => `/x/${l.id}`}
        more={{ href: '/listas', text: 'Suas Listas' }}
      />,
    )
    expect(
      screen.getByRole('link', { name: 'Faróis' }).getAttribute('href'),
    ).toBe('/x/faróis-1')
    expect(screen.getByText('3 filmes')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Suas Listas' })).toBeTruthy()
    rerender(<ListShelf lists={[]} href={() => ''} />)
    expect(screen.getByText('Nenhuma Lista pública ainda.')).toBeTruthy()
  })

  it('creates a Lista by its title and says what happened', () => {
    const { rerender } = render(
      <MyListsScreen lists={[LIST]} done="excluida" />,
    )
    expect(screen.getByRole('status').textContent).toBe('Lista excluída.')
    expect(
      screen.getByRole('link', { name: 'Faróis' }).getAttribute('href'),
    ).toBe('/listas/far%C3%B3is-1')
    expect(
      screen.getByRole('textbox', { name: 'Título' }).closest('form')?.action,
    ).toMatch(/\/lista\/criar$/)
    rerender(<MyListsScreen lists={null} refusal="titulo" />)
    expect(screen.getAllByRole('alert').map((a) => a.textContent)).toEqual([
      'A Lista precisa de um título.',
      'As Listas não abriram agora. Tente de novo daqui a pouco.',
    ])
  })
})

// FilmListEditor:
