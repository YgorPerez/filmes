// @vitest-environment jsdom
// The Lista editor (#596), whose order changes in place with the
// JavaScript and posts as it stands. Apart from film-list.test.tsx, which
// it made slow.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { FilmListJson } from '@filmes/engine'
import { afterEach, expect, it, vi } from 'vite-plus/test'
import { FilmListEditor } from './film-list-editor'

vi.mock('./film-search', () => ({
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

const { save } = vi.hoisted(() => ({
  save: vi.fn<
    (args: {
      data: import('#/content/list-mutations').ListEdit
    }) => Promise<object>
  >(),
}))
vi.mock('#/content/list-mutations', async (original) => ({
  ...(await original<typeof import('#/content/list-mutations')>()),
  saveList: save,
}))

const posted = (container: HTMLElement) => {
  save.mockReturnValueOnce(new Promise(() => {}))
  fireEvent.submit(container.querySelector('form')!)
  const { data } = save.mock.lastCall![0]
  return data.items.map(({ film, note }) => [film, note])
}

it('takes a film out, edits a note and numbers only a numbered Lista', async () => {
  const user = userEvent.setup({ delay: null })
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
  // An empty note is folded behind "+ comentário" (#1044), which opens it with
  // the focus in it.
  expect(
    screen.queryByRole('textbox', { name: 'Comentário sobre Quermesse' }),
  ).toBeNull()
  await user.click(
    screen.getByRole('button', {
      name: 'Escrever um comentário sobre Quermesse',
    }),
  )
  const note = screen.getByRole('textbox', {
    name: 'Comentário sobre Quermesse',
  })
  expect(document.activeElement).toBe(note)
  await user.type(note, 'Festa.')
  expect(posted(container)).toEqual([
    ['tt9000101', 'O mar.'],
    ['tt9000103', 'Festa.'],
  ])
  const form = new FormData(container.querySelector<HTMLFormElement>('form')!)
  expect([form.get('numerada'), form.get('visibilidade')]).toEqual([
    null,
    'publica',
  ])
})

it('takes the focus to the search when the last film goes', async () => {
  const user = userEvent.setup({ delay: null })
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
  const user = userEvent.setup({ delay: null })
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

const pointer = (type: string, clientY = 0) =>
  window.dispatchEvent(new MouseEvent(type, { clientY }))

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
  expect(remove.closest('form')?.querySelector('[name=titulo]')).toBeNull()
  expect(
    screen
      .getByRole('link', { name: 'Ver como os outros veem' })
      .getAttribute('href'),
  ).toBe('/u/ana/lista/far%C3%B3is-1')
})

it('asks before leaving with changes not saved, but not for a search nor Salvar (#968)', async () => {
  const user = userEvent.setup({ delay: null })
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
  expect(onUnsaved).not.toHaveBeenCalled()

  await user.click(
    screen.getByRole('button', {
      name: 'Escrever um comentário sobre Quermesse',
    }),
  )
  await user.type(
    screen.getByRole('textbox', { name: 'Comentário sobre Quermesse' }),
    'Festa.',
  )
  expect(leave()).toBe(true)
  expect(onUnsaved).toHaveBeenLastCalledWith(true)

  const form = container.querySelector<HTMLFormElement>('form')!
  form.addEventListener('submit', (event) => event.preventDefault())
  fireEvent.submit(form)
  expect(leave()).toBe(false)
  expect(onUnsaved).toHaveBeenLastCalledWith(false)
})
