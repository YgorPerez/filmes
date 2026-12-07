// @vitest-environment happy-dom
// The Catálogo combobox (#924): the arrows walk the list, Enter takes the
// option walked to (the first with none), Esc closes, a tap takes; the
// status under the field says why there is no list; each option's row has
// its poster once the provider gives it.
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vite-plus/test'
import type { SearchAnswer } from '#/platform/catalog-search'
import { CatalogCombobox } from './catalog-combobox'
import { CATALOG_SEARCH } from './catalog-search.copy'
import { filmOptions } from './search-items'
import { SearchCoversProvider } from './kit/search-covers'

afterEach(cleanup)

const film = (id: string, title: string) => ({
  id,
  title,
  year: 2019,
  votes: 4000,
  rating: 7.4,
  directors: ['Lia Couto'],
  brTitle: null,
  originalTitle: null,
  exact: false,
})
const FILMS = [film('tt9000301', 'Cais 3'), film('tt9000302', 'Cais 4')]
const answer = (films: unknown[]): SearchAnswer =>
  ({
    query: 'cais',
    found: {
      query: 'cais',
      films,
      people: [],
      genres: [],
      series: [],
      shows: [],
    },
  }) as never

const combobox = (
  initial: SearchAnswer | null,
  extra: { keep?: boolean } = {},
) => {
  const onPick = vi.fn<(id: string) => void>()
  const onType = vi.fn<(text: string) => void>()
  const onAnswer = vi.fn<(answer: SearchAnswer | null) => void>()
  render(
    <CatalogCombobox
      label="Filme"
      hint="pelo título"
      name="buscar"
      initial={initial}
      search={() => Promise.resolve(initial)}
      optionsOf={filmOptions}
      onPick={(value: { id: string }) => onPick(value.id)}
      onType={onType}
      onAnswer={onAnswer}
      error={{ id: 'e', text: 'Escolha um filme.' }}
      {...extra}
    />,
  )
  return { onPick, onType, onAnswer, field: screen.getByRole('combobox') }
}

it('walks the list with the arrows, and Enter takes the option walked to', () => {
  const { onPick, field } = combobox(answer(FILMS))
  expect(field.getAttribute('aria-expanded')).toBe('true')
  fireEvent.keyDown(field, { key: 'ArrowDown' })
  fireEvent.keyDown(field, { key: 'ArrowDown' })
  expect(field.getAttribute('aria-activedescendant')).toBe(
    screen.getAllByRole('option')[1]!.id,
  )
  // Up from the first wraps to the last.
  fireEvent.keyDown(field, { key: 'ArrowUp' })
  fireEvent.keyDown(field, { key: 'ArrowUp' })
  expect(screen.getAllByRole('option')[1]!.getAttribute('aria-selected')).toBe(
    'true',
  )
  fireEvent.keyDown(field, { key: 'Enter' })
  expect(onPick).toHaveBeenCalledWith('tt9000302')
  // The field empties for the next pick, and the list closes.
  expect((field as HTMLInputElement).value).toBe('')
  expect(field.getAttribute('aria-expanded')).toBe('false')
})

it('takes the first option on Enter with none walked to, and keeps the text when asked', () => {
  const { onPick, field } = combobox(answer(FILMS), { keep: true })
  fireEvent.keyDown(field, { key: 'Enter' })
  expect(onPick).toHaveBeenCalledWith('tt9000301')
  expect((field as HTMLInputElement).value).toBe('cais')
  // The arrows open the list again.
  fireEvent.keyDown(field, { key: 'ArrowDown' })
  expect(field.getAttribute('aria-expanded')).toBe('true')
})

it('closes on Esc and on blur, opens on focus, and a tap takes an option', () => {
  const { onPick, onType, field } = combobox(answer(FILMS))
  fireEvent.keyDown(field, { key: 'Escape' })
  expect(field.getAttribute('aria-expanded')).toBe('false')
  // Enter with the list closed takes nothing.
  fireEvent.keyDown(field, { key: 'Enter' })
  expect(onPick).not.toHaveBeenCalled()
  fireEvent.focus(field)
  expect(field.getAttribute('aria-expanded')).toBe('true')
  fireEvent.blur(field)
  expect(field.getAttribute('aria-expanded')).toBe('false')
  // Typing opens the list; back to the text searched, it shows at once.
  fireEvent.change(field, { target: { value: 'cai' } })
  fireEvent.change(field, { target: { value: 'cais' } })
  expect(onType).toHaveBeenCalledWith('cais')
  fireEvent.mouseDown(screen.getByRole('listbox'))
  fireEvent.keyDown(screen.getAllByRole('option')[0]!, { key: 'Enter' })
  expect(onPick).toHaveBeenCalledWith('tt9000301')
  fireEvent.change(field, { target: { value: 'cai' } })
  fireEvent.change(field, { target: { value: 'cais' } })
  fireEvent.click(screen.getAllByRole('option')[1]!)
  expect(onPick).toHaveBeenLastCalledWith('tt9000302')
})

it('says what the search found when there is no list', () => {
  combobox(answer([]))
  expect(screen.getByRole('status').textContent).toBe(CATALOG_SEARCH.none)
  expect(screen.getByText('Escolha um filme.')).toBeTruthy()
  cleanup()

  combobox({ query: 'cais', refused: 'indisponivel' } as never)
  expect(screen.getByText(CATALOG_SEARCH.refusals.indisponivel)).toBeTruthy()
  cleanup()

  combobox(answer(FILMS))
  // The count is for a screen reader.
  expect(screen.getByRole('status').textContent).toBe(CATALOG_SEARCH.count(2))
})

it('gives each film its poster, asked once', async () => {
  const load = vi.fn<
    (ids: readonly string[]) => Promise<Record<string, string | null>>
  >((ids) =>
    Promise.resolve(Object.fromEntries(ids.map((id) => [id, `/p/${id}.jpg`]))),
  )
  const initial = answer(FILMS)
  render(
    <SearchCoversProvider value={load}>
      <CatalogCombobox
        label="Filme"
        initial={initial}
        search={() => Promise.resolve(initial)}
        optionsOf={filmOptions}
        onPick={() => undefined}
      />
    </SearchCoversProvider>,
  )
  await waitFor(() =>
    expect(
      document.querySelectorAll('[role="option"] img').length,
    ).toBeGreaterThan(0),
  )
  expect(load).toHaveBeenCalledTimes(1)
  expect(load).toHaveBeenCalledWith(['tt9000301', 'tt9000302'])
})

it('tells the page each answer that lands, not the one it started with', async () => {
  const { onAnswer, field } = combobox(answer(FILMS))
  expect(onAnswer).not.toHaveBeenCalled()
  fireEvent.change(field, { target: { value: 'tt9000302' } })
  await waitFor(() => expect(onAnswer).toHaveBeenCalledWith(answer(FILMS)))
})
