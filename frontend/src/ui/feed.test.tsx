// @vitest-environment jsdom
// The Feed: each card, the empty hint, and "Carregar mais", which asks for
// the next page by hand (#895).
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { excerpt } from './excerpt'
import { FeedScreen } from './feed'
import { FEED_ITEMS } from './feed.fixture'

afterEach(cleanup)

// FeedScreen:
it('shows who, what, the Nota and the Resenha, folding a Spoiler', () => {
  render(<FeedScreen page={{ items: FEED_ITEMS, next: null }} />)
  expect(
    screen
      .getAllByRole('link', { name: 'Beto viu' })
      .map((a) => a.getAttribute('href')),
  ).toEqual(['/u/beto', '/u/beto'])
  expect(screen.getByLabelText('nota 9 de 10')).toBeTruthy()
  expect(screen.getByText(/O farol no fim/).textContent).toMatch(/…$/)
  const spoiler = screen.getByText('O barco afunda no final.')
  expect(spoiler.closest('details')?.open).toBe(false)
  expect(
    screen.getByRole('link', { name: 'Caio criou uma Lista' }),
  ).toBeTruthy()
  expect(screen.getByText('7 filmes · numerada')).toBeTruthy()
  expect(screen.getByText('O Farol de Areia · Quermesse')).toBeTruthy()
  expect(screen.getByRole('link', { name: 'Caio reviu' })).toBeTruthy()
  // The day she watched, not the day she wrote it (#1108).
  expect(screen.getAllByText(/^em 19 nov 2026$/)).toHaveLength(2)
  expect(screen.getByText('não lembra quando')).toBeTruthy()
  expect(screen.queryByText(/20 nov 2026/)).toBeNull()
  expect(screen.getByText('19 nov 2026')).toBeTruthy()
  // The title and the button open the entry's page (#1039).
  expect(
    screen
      .getAllByRole('link', { name: 'Curtir e comentar' })[0]
      ?.getAttribute('href'),
  ).toBe('/u/beto/diario/2026-11-20-2')
  expect(
    screen.getByRole('link', { name: 'O Farol de Areia' }).getAttribute('href'),
  ).toBe('/u/beto/diario/2026-11-20-2')
  expect(screen.getByText('2 curtidas · 1 comentário')).toBeTruthy()
  expect(screen.getByText('Isso é tudo por enquanto.')).toBeTruthy()
})

it('says a changed Lista changed', () => {
  const list = FEED_ITEMS[2]
  if (list?.kind !== 'list') throw new Error('no list')
  render(
    <FeedScreen
      page={{
        items: [{ ...list, list: { ...list.list, created: false } }],
        next: null,
      }}
    />,
  )
  expect(
    screen.getByRole('link', { name: 'Caio mudou uma Lista' }),
  ).toBeTruthy()
  expect(
    screen.getByRole('link', { name: 'Ver a Lista' }).getAttribute('href'),
  ).toBe(`/u/${list.person.handle}/lista/${list.list.id}`)
})

it('hints how to follow when it is empty, with no one suggested', () => {
  render(<FeedScreen page={{ items: [], next: null }} />)
  expect(
    screen.getByRole('heading', { name: 'Seu Feed está vazio' }),
  ).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Carregar mais' })).toBeNull()
})

it('asks for the next page by hand, and says when it failed (#895)', () => {
  const more = vi.fn<() => void>()
  const page = { items: FEED_ITEMS.slice(0, 1), next: 'a' }
  const { rerender } = render(
    <FeedScreen page={page} more={{ more, loading: false, failed: false }} />,
  )
  fireEvent.click(screen.getByRole('button', { name: 'Carregar mais' }))
  expect(more).toHaveBeenCalled()
  rerender(
    <FeedScreen page={page} more={{ more, loading: false, failed: true }} />,
  )
  expect(screen.getByText('Não deu para trazer mais.')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBeTruthy()
  // The last page says it is the end, with no button.
  rerender(
    <FeedScreen
      page={{ ...page, next: null }}
      more={{ more, loading: false, failed: false }}
    />,
  )
  expect(screen.queryByRole('button', { name: 'Carregar mais' })).toBeNull()
  expect(screen.getByText('Isso é tudo por enquanto.')).toBeTruthy()
})

describe('excerpt', () => {
  it('keeps a short text and cuts a long one at a word', () => {
    expect(excerpt('curto')).toBe('curto')
    expect(excerpt('um dois três quatro', 10)).toBe('um dois…')
    expect(excerpt('abcdefghijklmno', 10)).toBe('abcdefghij…')
  })
})
