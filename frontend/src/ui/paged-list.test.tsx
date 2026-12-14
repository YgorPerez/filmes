// @vitest-environment jsdom
// A list that grows as it scrolls (#895): the button asks for the next
// page by hand and, once the page is drawn, puts the focus on its first
// row, once.
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vite-plus/test'
import { PagedList } from './paged-list'

afterEach(cleanup)

const WORDS = {
  more: 'Mais',
  loading: 'Carregando…',
  failed: 'Não veio.',
  retry: 'Tentar de novo',
}

function List({ items, more }: { items: string[]; more: () => void }) {
  return (
    <PagedList
      items={items}
      keyOf={(item) => item}
      itemId={(item) => `linha-${item}`}
      renderItem={(item) => <a href={`/${item}`}>{item}</a>}
      label="Linhas"
      estimateRow={40}
      more={{ more, loading: false, failed: false }}
      hasMore
      words={WORDS}
    />
  )
}

test('the button asks for a page and the focus goes to its first row once', async () => {
  const more = vi.fn<() => void>()
  const { rerender } = render(<List items={['a', 'b']} more={more} />)
  fireEvent.click(screen.getByRole('button', { name: 'Mais' }))
  expect(more).toHaveBeenCalled()
  rerender(<List items={['a', 'b', 'c']} more={more} />)
  const first = await screen.findByRole('link', { name: 'c' })
  await waitFor(() => expect(document.activeElement).toBe(first))
  screen.getByRole('link', { name: 'a' }).focus()
  rerender(<List items={['a', 'b', 'c', 'd']} more={more} />)
  expect(document.activeElement).toBe(screen.getByRole('link', { name: 'a' }))
})
