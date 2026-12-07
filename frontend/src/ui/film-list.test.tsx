// @vitest-environment jsdom
// The Listas (#596): the public page, the shelf, `/listas` and the editor,
// whose order changes in place with the JavaScript and posts as it stands.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { FilmListJson } from '@filmes/engine'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { FilmListScreen, ListShelf } from './film-list'
import { FilmListEditor } from './film-list-editor'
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
      '1º O Farol de Areia (2012)',
      '2º Maré Baixa (2015)',
      '3º Quermesse',
    ])
    expect(screen.getByText('O mar.')).toBeTruthy()
    // The way back is her Perfil, at her Listas.
    expect(
      screen.getByRole('link', { name: 'Lista de Ana' }).getAttribute('href'),
    ).toBe('/u/ana#listas')
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.queryByRole('link', { name: 'Editar esta Lista' })).toBeNull()
    // A visitor has no film page to open: `/filme` is behind the login.
    expect(screen.queryByRole('link', { name: /O Farol/ })).toBeNull()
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
    // Each film opens its page for whoever is logged in (#1039).
    expect(
      screen
        .getByRole('link', { name: 'O Farol de Areia (2012)' })
        .getAttribute('href'),
    ).toBe('/filme/tt9000101')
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
      screen.getByRole('link', { name: /^Faróis/ }).getAttribute('href'),
    ).toBe('/listas/far%C3%B3is-1')
    expect(
      screen.getByRole('textbox', { name: 'Título' }).closest('form')?.action,
    ).toMatch(/\/lista\/criar$/)
    rerender(<MyListsScreen lists={null} refusal="titulo" />)
    expect(screen.getAllByRole('alert').map((a) => a.textContent)).toEqual([
      'A Lista precisa de um título.',
      'Não deu para abrir as Listas agora. Tente de novo daqui a pouco.',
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
  // An empty note is folded behind "+ nota" (#1044), which opens it with
  // the focus in it.
  expect(
    screen.queryByRole('textbox', { name: 'Nota sobre Quermesse' }),
  ).toBeNull()
  await user.click(
    screen.getByRole('button', { name: 'Escrever uma nota sobre Quermesse' }),
  )
  const note = screen.getByRole('textbox', { name: 'Nota sobre Quermesse' })
  expect(document.activeElement).toBe(note)
  await user.type(note, 'Festa.')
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
  // The answer of the page's search is open under the field.
  await user.click(screen.getByRole('option', { name: /^O Farol de Areia/ }))
  await user.type(screen.getByRole('combobox'), 'farol')
  await user.click(
    await screen.findByRole('option', { name: /^O Farol de Areia/ }),
  )
  expect(posted(container)).toEqual([['tt9000101', '']])
  expect(screen.getByText(/já está na Lista/)).toBeTruthy()
})

/** jsdom lays nothing out: each row is 100 px high, one under another. */
function layRows() {
  return vi
    .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockImplementation(function (this: HTMLElement) {
      const top = Number(this.dataset.listIndex ?? 0) * 100
      return DOMRect.fromRect({ x: 0, y: top, width: 300, height: 100 })
    })
}

const pointer = (type: string, clientY = 0) =>
  window.dispatchEvent(new MouseEvent(type, { clientY }))

it('drags a film by its handle with a finger, where it lands', () => {
  const laid = layRows()
  const { container } = render(<FilmListEditor list={LIST} search={null} />)
  const grips = container.querySelectorAll('[data-drag-handle]')
  fireEvent.pointerDown(grips[2]!, { pointerType: 'touch' })
  act(() => {
    pointer('pointermove', 10)
  })
  act(() => {
    pointer('pointerup')
  })
  expect(posted(container).map(([film]) => film)).toEqual([
    'tt9000103',
    'tt9000101',
    'tt9000102',
  ])
  // The focus stays on the film moved, and the move is said.
  expect(document.activeElement?.getAttribute('aria-label')).toContain(
    'Quermesse',
  )
  expect(screen.getByText('Quermesse no 1º lugar de 3.')).toBeTruthy()
  // Salvar and the warning stay at the bottom of the screen.
  expect(screen.getByRole('status').parentElement?.className).toContain(
    'sticky',
  )
  // A drag that ends in its own place changes nothing.
  fireEvent.pointerDown(grips[0]!, { pointerType: 'touch' })
  act(() => {
    pointer('pointerup')
  })
  expect(posted(container).map(([film]) => film)[0]).toBe('tt9000103')
  laid.mockRestore()
})

it('scrolls the window while a film is dragged near its edges', () => {
  vi.useFakeTimers({
    toFake: ['requestAnimationFrame', 'cancelAnimationFrame'],
  })
  const scrolled = vi.spyOn(window, 'scrollBy').mockImplementation(() => {})
  const { container } = render(<FilmListEditor list={LIST} search={null} />)
  const grip = container.querySelectorAll('[data-drag-handle]')[0]!
  fireEvent.pointerDown(grip, { pointerType: 'touch' })
  act(() => {
    pointer('pointermove', 10)
  })
  act(() => {
    vi.advanceTimersToNextFrame()
  })
  act(() => {
    pointer('pointermove', window.innerHeight - 10)
  })
  act(() => {
    vi.advanceTimersToNextFrame()
  })
  act(() => {
    pointer('pointermove', window.innerHeight / 2)
  })
  act(() => {
    vi.advanceTimersToNextFrame()
  })
  expect(scrolled.mock.calls).toEqual([
    [0, -8],
    [0, 8],
  ])
  // Once the finger is lifted, nothing scrolls.
  act(() => {
    pointer('pointermove', 10)
  })
  act(() => {
    pointer('pointerup')
  })
  act(() => {
    vi.advanceTimersToNextFrame()
  })
  expect(scrolled).toHaveBeenCalledTimes(2)
  scrolled.mockRestore()
  vi.useRealTimers()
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

it('asks before leaving with changes not saved, but not for a search nor Salvar (#968)', async () => {
  const user = userEvent.setup()
  const onUnsaved = vi.fn<(unsaved: boolean) => void>()
  const { container } = render(
    <FilmListEditor list={LIST} search={null} onUnsaved={onUnsaved} />,
  )
  const leave = () => {
    const event = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(event)
    return event.defaultPrevented
  }

  await user.type(
    screen.getByRole('combobox', { name: /Filme para a Lista/ }),
    'mar',
  )
  expect(leave()).toBe(false)
  expect(onUnsaved).toHaveBeenLastCalledWith(false)

  await user.click(
    screen.getByRole('button', { name: 'Escrever uma nota sobre Quermesse' }),
  )
  await user.type(
    screen.getByRole('textbox', { name: 'Nota sobre Quermesse' }),
    'Festa.',
  )
  expect(leave()).toBe(true)
  expect(onUnsaved).toHaveBeenLastCalledWith(true)

  const form = container.querySelector<HTMLFormElement>(
    'form[action="/lista/salvar"]',
  )!
  form.addEventListener('submit', (event) => event.preventDefault())
  fireEvent.submit(form)
  expect(leave()).toBe(false)
  expect(onUnsaved).toHaveBeenLastCalledWith(false)
})
