// @vitest-environment jsdom
// The Listas (#596): the public page, the shelf, `/listas` and the editor,
// whose order changes in place with the JavaScript and posts as it stands.
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { FilmListJson } from '@filmes/engine'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { FilmListScreen, ListShelf } from './film-list'
import { FilmListEditor } from './film-list-editor'
import { MyListsScreen } from './film-lists'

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

/** The films the form posts, in order, with their notes. */
const posted = (container: HTMLElement) => {
  const form = container.querySelector<HTMLFormElement>(
    'form[action="/lista/salvar"]',
  )!
  const data = new FormData(form)
  return data.getAll('filme').map((film, i) => [film, data.getAll('nota')[i]])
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
it('moves a film by its arrows, keeping the focus on it, and posts the order', async () => {
  const user = userEvent.setup()
  const { container } = render(<FilmListEditor list={LIST} search={null} />)
  await user.click(
    screen.getByRole('button', { name: 'Descer O Farol de Areia (2012)' }),
  )
  expect(posted(container)).toEqual([
    ['tt9000102', ''],
    ['tt9000101', 'O mar.'],
    ['tt9000103', ''],
  ])
  expect(document.activeElement?.getAttribute('aria-label')).toBe(
    'Descer O Farol de Areia (2012)',
  )
  // At the end, the focus goes to the arrow that still moves it.
  await user.keyboard('{Enter}')
  expect(document.activeElement?.getAttribute('aria-label')).toBe(
    'Subir O Farol de Areia (2012)',
  )
  expect(posted(container).map(([film]) => film)).toEqual([
    'tt9000102',
    'tt9000103',
    'tt9000101',
  ])
  expect(
    screen.getByText(/O Farol de Areia \(2012\) no 3º lugar de 3/),
  ).toBeTruthy()
  expect(screen.getByText('Há mudanças não salvas.')).toBeTruthy()
  await user.click(
    screen.getByRole('button', { name: 'Subir Maré Baixa (2015)' }),
  )
  expect(posted(container)[0]?.[0]).toBe('tt9000102')
})

it('takes a film out, edits a note and numbers only a numbered Lista', async () => {
  const user = userEvent.setup()
  const { container } = render(<FilmListEditor list={LIST} search={null} />)
  expect(screen.getByText('1º')).toBeTruthy()
  await user.click(screen.getByRole('checkbox', { name: 'Numerada' }))
  expect(screen.queryByText('1º')).toBeNull()
  await user.click(
    screen.getByRole('button', { name: 'Tirar Maré Baixa (2015)' }),
  )
  expect(document.activeElement?.getAttribute('aria-label')).toBe(
    'Tirar Quermesse',
  )
  await user.type(
    screen.getByRole('textbox', { name: 'Nota sobre Quermesse' }),
    'Festa.',
  )
  expect(posted(container)).toEqual([
    ['tt9000101', 'O mar.'],
    ['tt9000103', 'Festa.'],
  ])
  const form = new FormData(
    container.querySelector<HTMLFormElement>('form[action="/lista/salvar"]')!,
  )
  expect([form.get('numerada'), form.get('visibilidade')]).toEqual([
    null,
    'publica',
  ])
})

it('takes the focus to the search when the last film goes', async () => {
  const user = userEvent.setup()
  render(
    <FilmListEditor
      list={{ ...LIST, items: LIST.items.slice(0, 1) }}
      search={null}
    />,
  )
  await user.click(
    screen.getByRole('button', { name: 'Tirar O Farol de Areia (2012)' }),
  )
  expect(screen.getByText(/Nenhum filme ainda/)).toBeTruthy()
  expect(document.activeElement?.getAttribute('name')).toBe('buscar')
})

it('puts a film of the search at the end, once', async () => {
  const user = userEvent.setup()
  const { container } = render(
    <FilmListEditor
      list={{ ...LIST, items: [] }}
      search={{
        query: 'farol',
        found: {
          query: 'farol',
          films: [
            {
              id: 'tt9000101',
              title: 'O Farol de Areia',
              year: 2012,
              votes: 1000,
              rating: null,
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
      }}
      done="salva"
    />,
  )
  expect(screen.getAllByRole('status')[0]?.textContent).toBe('Lista salva.')
  const pick = screen.getByRole('button', {
    name: /^Pôr O Farol de Areia/,
  })
  await user.click(pick)
  await user.click(pick)
  expect(posted(container)).toEqual([['tt9000101', '']])
  expect(screen.getByText(/já está na Lista/)).toBeTruthy()
})

it('drops a dragged film where it lands', () => {
  const { container } = render(<FilmListEditor list={LIST} search={null} />)
  const grips = container.querySelectorAll('[draggable=true]')
  const rows = container.querySelectorAll('ol > li > div')
  const dataTransfer = {
    setData: () => {},
    effectAllowed: '',
    dropEffect: '',
  }
  fireEvent.dragStart(grips[2]!, { dataTransfer })
  fireEvent.dragOver(rows[0]!, { dataTransfer })
  fireEvent.drop(rows[0]!, { dataTransfer })
  expect(posted(container).map(([film]) => film)).toEqual([
    'tt9000103',
    'tt9000101',
    'tt9000102',
  ])
  // A drop on its own place changes nothing.
  fireEvent.dragStart(grips[0]!, { dataTransfer })
  fireEvent.dragEnd(grips[0]!, { dataTransfer })
  fireEvent.drop(rows[1]!, { dataTransfer })
  expect(posted(container).map(([film]) => film)[0]).toBe('tt9000103')
})

it('scrolls the window while a film is dragged near its edges', () => {
  const scrolled = vi.spyOn(window, 'scrollBy').mockImplementation(() => {})
  const { container } = render(<FilmListEditor list={LIST} search={null} />)
  const grip = container.querySelectorAll('[draggable=true]')[0]!
  fireEvent.dragStart(grip, {
    dataTransfer: { setData: () => {}, effectAllowed: '' },
  })
  const over = (clientY: number) =>
    window.dispatchEvent(new MouseEvent('dragover', { clientY }))
  over(10)
  over(window.innerHeight - 10)
  over(window.innerHeight / 2)
  expect(scrolled.mock.calls).toEqual([
    [0, -24],
    [0, 24],
  ])
  // The drag whose row left the page is over at the next move.
  fireEvent.mouseMove(window)
  over(10)
  expect(scrolled).toHaveBeenCalledTimes(2)
  scrolled.mockRestore()
})

it('says a refusal, and deletes in a second step', () => {
  render(<FilmListEditor list={LIST} search={null} refusal="filme" />)
  expect(screen.getByRole('alert').textContent).toContain(
    'não está no Catálogo',
  )
  const remove = screen.getByRole('button', {
    name: 'Excluir de vez',
    hidden: true,
  })
  expect(remove.closest('form')?.getAttribute('action')).toBe('/lista/excluir')
  expect(
    screen
      .getByRole('link', { name: 'Ver como os outros veem' })
      .getAttribute('href'),
  ).toBe('/u/ana/lista/far%C3%B3is-1')
})

// jsdom measures every row as 0 px high, so which rows are drawn is the
// story's to check (FiveHundred, in a browser); here, what the form posts:
// every film, and the note of the first, whose row is off the page.
it('posts every film of a long Lista from the state', async () => {
  const user = userEvent.setup()
  const items = Array.from({ length: 500 }, (_, i) => ({
    film: `tt${String(9100000 + i)}`,
    title: `Filme ${i + 1}`,
    year: 2000,
    note: i === 0 ? 'O primeiro.' : null,
  }))
  const { container } = render(
    <FilmListEditor list={{ ...LIST, items }} search={null} />,
  )
  const first = container.querySelector('ol > li h3')?.textContent ?? ''
  const at = Number(/(\d+)º/.exec(first)?.[1]) - 1
  await user.click(
    screen.getByRole('button', { name: `Descer Filme ${at + 1} (2000)` }),
  )
  const sent = posted(container)
  expect(sent).toHaveLength(500)
  expect(sent[0]).toEqual(['tt9100000', 'O primeiro.'])
  expect(sent.slice(at, at + 2).map(([film]) => film)).toEqual([
    `tt${String(9100000 + at + 1)}`,
    `tt${String(9100000 + at)}`,
  ])
})
