// @vitest-environment happy-dom
// A title's sheet ahead of the tap (#4698): what it says while the title is
// read, and what reaching for a card reads.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, expect, it, vi } from 'vite-plus/test'
import {
  TitleSheetAhead,
  titleIntent,
  useTitleSheetOnScroll,
} from './title-ahead'

const read = vi.hoisted(() =>
  // The title never comes: the sheet stays as it opened.
  vi.fn<(asked: { data: { id: string } }) => Promise<never>>(
    () => new Promise(() => {}),
  ),
)
vi.mock('#/content/film-page', async (original) => ({
  ...(await original<object>()),
  readTitleBundle: read,
}))

afterEach(() => {
  cleanup()
  read.mockClear()
})

const page = (children: ReactNode) => (
  <QueryClientProvider client={new QueryClient()}>
    {children}
  </QueryClientProvider>
)

const sheetCame = vi.hoisted(() => vi.fn<() => void>())
vi.mock('./ds/sheet', async (original) => {
  const sheet = await original<typeof import('./ds/sheet')>()
  return {
    ...sheet,
    preloadSheet: () => {
      sheetCame()
      return sheet.preloadSheet()
    },
  }
})

it('asks for the sheet once, as she first scrolls a list of titles', () => {
  function List() {
    useTitleSheetOnScroll()
    return null
  }
  render(<List />)
  expect(sheetCame).not.toHaveBeenCalled()
  fireEvent.scroll(window)
  fireEvent.scroll(window)
  expect(sheetCame).toHaveBeenCalledOnce()
})

it('says the name the card knows while the title is read', async () => {
  render(
    page(
      <TitleSheetAhead id="tt9000602" name="Casa Vazia" onClose={() => {}} />,
    ),
  )
  expect(
    await screen.findByRole(
      'heading',
      { name: 'Casa Vazia' },
      { timeout: 10_000 },
    ),
  ).toBeTruthy()
  expect(screen.getByRole('status').textContent).not.toBe('')
})

it('reads the title once, as a press reaches for its card', async () => {
  const { preload: _, ...link } = titleIntent(new QueryClient(), 'tt9000602')
  render(
    <a href="/filme/tt9000602" {...link}>
      Casa Vazia
    </a>,
  )
  const card = screen.getByRole('link')
  expect(read).not.toHaveBeenCalled()
  fireEvent.pointerDown(card)
  fireEvent.pointerDown(card)
  await waitFor(() => expect(read).toHaveBeenCalled())
  expect(read).toHaveBeenCalledOnce()
  expect(read.mock.calls[0]![0].data.id).toBe('tt9000602')
})
