// @vitest-environment happy-dom
// The search of the Favoritos editor (#3489): what it asks as she types, and
// which answer it shows. The answers are the test's, over a clock it moves.
import type {
  FavoriteChoicesPage,
  FavoritesSource,
} from '@filmes/finder/favorites'
import { PROFILE_WORDS } from '@filmes/finder/profile-words'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'
import { FavoritesEditor } from './favorites-editor'

const words = PROFILE_WORDS.favorites

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))

/** The editor, open and with nothing read yet; `answers` holds each text asked for. */
async function openEditor() {
  const asked: string[] = []
  const answers = new Map<string, (page: FavoriteChoicesPage) => void>()
  const source: FavoritesSource = {
    choices: ({ query = '' }) => {
      asked.push(query)
      return new Promise((resolve) => answers.set(query, resolve))
    },
    save: () => Promise.resolve(),
  }
  const page = render(
    <QueryClientProvider client={new QueryClient()}>
      <FavoritesEditor slug="ana" favorites={[]} source={source} />
    </QueryClientProvider>,
  )
  await pass(0)
  return {
    asked,
    leave: page.unmount,
    type: (text: string) =>
      fireEvent.change(screen.getByRole('searchbox'), {
        target: { value: text },
      }),
    answer: async (query: string, title: string) => {
      answers.get(query)!({
        source: query ? 'search' : 'votes',
        titles: [{ film: title, title, year: 2000, poster: null }],
        next: null,
      })
      await pass(0)
    },
  }
}

const offered = (title: string) =>
  screen.queryByRole('button', { name: words.put(`${title} (2000)`) })

it('asks once, for the last text, after she stops typing', async () => {
  const editor = await openEditor()
  for (const text of ['fa', 'far', 'faro', 'farol']) {
    editor.type(text)
    await pass(200)
  }
  expect(editor.asked).toEqual([''])

  await pass(100)
  expect(editor.asked).toEqual(['', 'farol'])

  // A space around the same name asks nothing.
  editor.type('farol ')
  await pass(1000)
  expect(editor.asked).toEqual(['', 'farol'])
})

it('never shows the answer to an older text', async () => {
  const editor = await openEditor()
  editor.type('farol')
  await pass(300)
  editor.type('vila')
  await editor.answer('farol', 'O Farol')
  expect(offered('O Farol')).toBeNull()

  await pass(300)
  expect(offered('O Farol')).toBeNull()

  await editor.answer('vila', 'Vila Serena')
  expect(offered('Vila Serena')).not.toBeNull()
})

it('goes back at once to what it offered when the field is cleared', async () => {
  const editor = await openEditor()
  await editor.answer('', 'Fronteira')
  editor.type('farol')
  await pass(300)
  editor.type('')
  await pass(0)
  expect(offered('Fronteira')).not.toBeNull()
  expect(editor.asked).toEqual(['', 'farol'])
})

it('asks nothing once she leaves the page', async () => {
  const editor = await openEditor()
  editor.type('farol')
  editor.leave()
  await pass(1000)
  expect(editor.asked).toEqual([''])
})
