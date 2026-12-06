// @vitest-environment jsdom
// The Feed: each card, the empty hint, and "Carregar mais" as a link and,
// with the JavaScript, adding the next page under this one.
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { excerpt } from './excerpt'
import { FeedScreen } from './feed'
import { FEED_ITEMS } from './feed.fixture'

afterEach(cleanup)

describe('FeedScreen', () => {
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
    expect(
      screen
        .getAllByRole('link', { name: 'Ver no Perfil' })[0]
        ?.getAttribute('href'),
    ).toBe('/u/beto#diario-2026-11-20-2')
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
    expect(screen.queryByRole('link', { name: 'Carregar mais' })).toBeNull()
  })

  it('links to the next page before the JavaScript', () => {
    render(<FeedScreen page={{ items: FEED_ITEMS.slice(0, 1), next: 'k 1' }} />)
    const more = screen.getByRole('link', { name: 'Carregar mais' })
    expect(more.getAttribute('href')).toBe('/feed?antes=k%201')
    fireEvent.click(more)
  })

  it('adds the next page under this one, and says when it fails', async () => {
    const pages: Record<
      string,
      { items: typeof FEED_ITEMS; next: string | null } | null
    > = {
      a: { items: FEED_ITEMS.slice(1, 2), next: 'b' },
      b: null,
    }
    render(
      <FeedScreen
        page={{ items: FEED_ITEMS.slice(0, 1), next: 'a' }}
        loadMore={async (before) => pages[before] ?? null}
      />,
    )
    fireEvent.click(screen.getByRole('link', { name: 'Carregar mais' }))
    expect(await screen.findByText('Cais 2')).toBeTruthy()
    expect(screen.getByText('O Farol de Areia')).toBeTruthy()
    fireEvent.click(screen.getByRole('link', { name: 'Carregar mais' }))
    expect(
      await screen.findByText(/Não deu para carregar mais agora/),
    ).toBeTruthy()
  })
})

describe('excerpt', () => {
  it('keeps a short text and cuts a long one at a word', () => {
    expect(excerpt('curto')).toBe('curto')
    expect(excerpt('um dois três quatro', 10)).toBe('um dois…')
    expect(excerpt('abcdefghijklmno', 10)).toBe('abcdefghij…')
  })
})
