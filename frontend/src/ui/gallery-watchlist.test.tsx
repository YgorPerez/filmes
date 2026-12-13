// @vitest-environment happy-dom
// The Galeria's "Quero ver" (#566): the toggle in a poster's "…" menu, the
// "Na minha lista" mark it leaves, and, for a film only an import brought,
// the service where she removes it in place of the toggle.
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vite-plus/test'
import type { SeenAnswer } from '#/content/gallery-seen'
import type { WatchlistAnswer } from '#/content/gallery-watchlist'
import type { GalleryView } from '#/platform/gallery'
import { GalleryScreen } from './gallery'
import { GALLERY_OPTIONS } from './gallery.fixture'

afterEach(cleanup)

const film = (
  id: string,
  title: string,
  watchlist: string | null,
  seen: number | 'seen' | null = null,
): GalleryView['films'][number] => ({
  id,
  title,
  year: 2020,
  rating: null,
  poster: null,
  seen,
  watchlist,
})

const GALLERY: GalleryView = {
  films: [
    film('tt9000104', 'As Horas Lentas', null),
    film('tt9000301', 'Jardim Suspenso', 'Letterboxd'),
    film('tt9000105', 'Sal & Ferrugem', 'filmes'),
    film('tt9000101', 'O Farol de Areia', null, 8),
    film('tt9000102', 'Cais', 'filmes', 7),
  ],
  total: 5,
  more: false,
  options: GALLERY_OPTIONS,
}

const item = (title: string) =>
  within(screen.getByRole('list', { name: 'Filmes' }))
    .getByRole('link', { name: new RegExp(`^${title} \\(`) })
    .closest('li')!

const toggle = (title: string) =>
  within(item(title)).getByRole('button', { name: 'Quero ver' })

const answering = (...answers: WatchlistAnswer[]) => {
  const send = vi.fn<(form: FormData) => Promise<WatchlistAnswer>>()
  for (const answer of answers) send.mockResolvedValueOnce(answer)
  return send
}

const sent = (send: ReturnType<typeof vi.fn>) =>
  send.mock.calls.map(([form]) => [...(form as FormData).entries()])

const screenWith = (sendWatchlist?: ReturnType<typeof answering>) =>
  render(
    <GalleryScreen
      gallery={GALLERY}
      search={{}}
      sendSeen={vi.fn<(form: FormData) => Promise<SeenAnswer>>()}
      sendWatchlist={sendWatchlist}
    />,
  )

// the Galeria’s Quero ver:
it('marks the films on her lists', () => {
  screenWith(answering())

  expect(
    within(item('Sal & Ferrugem')).getByText('Na minha lista'),
  ).toBeTruthy()
  expect(
    within(item('Jardim Suspenso')).getByText('Na minha lista'),
  ).toBeTruthy()
  expect(
    within(item('As Horas Lentas')).queryByText('Na minha lista'),
  ).toBeNull()
})

it('marks a film on a list once, with the bookmark beside Já vi (#1651)', () => {
  screenWith(answering())
  const bookmarks = (title: string) =>
    item(title).querySelectorAll('svg[fill="currentColor"]').length

  expect(bookmarks('Sal & Ferrugem')).toBe(1)
  expect(bookmarks('Jardim Suspenso')).toBe(1)
  expect(bookmarks('As Horas Lentas')).toBe(0)
})

it('puts a film on her list and takes it off, from the bookmark beside Já vi (#1043)', async () => {
  const send = answering({ watchlist: 'filmes' }, { watchlist: null })
  screenWith(send)

  expect(toggle('As Horas Lentas').getAttribute('aria-pressed')).toBe('false')
  await userEvent.click(toggle('As Horas Lentas'))
  expect(toggle('As Horas Lentas').getAttribute('aria-pressed')).toBe('true')
  expect(
    within(item('As Horas Lentas')).getByText('Na minha lista'),
  ).toBeTruthy()

  await userEvent.click(toggle('As Horas Lentas'))
  expect(toggle('As Horas Lentas').getAttribute('aria-pressed')).toBe('false')
  expect(
    within(item('As Horas Lentas')).queryByText('Na minha lista'),
  ).toBeNull()
  expect(sent(send)).toEqual([
    [
      ['filme', 'tt9000104'],
      ['lista', 'sim'],
    ],
    [
      ['filme', 'tt9000104'],
      ['lista', 'nao'],
    ],
  ])
})

it('names the service of a film only an import brought, with no toggle', async () => {
  screenWith(answering())
  await userEvent.click(within(item('Jardim Suspenso')).getByText('Mais ações'))

  expect(
    within(item('Jardim Suspenso')).queryByRole('button', {
      name: 'Quero ver',
    }),
  ).toBeNull()
  expect(
    await within(item('Jardim Suspenso')).findByText(
      'Na sua lista do Letterboxd',
    ),
  ).toBeTruthy()
  expect(
    within(item('Jardim Suspenso')).getByText(
      'Para tirar, tire no Letterboxd.',
    ),
  ).toBeTruthy()
  expect(toggle('Sal & Ferrugem').getAttribute('aria-pressed')).toBe('true')
})

it('says why when nothing was written, and leaves the toggle as it was', async () => {
  screenWith(answering({ error: 'indisponivel' }))

  await userEvent.click(toggle('As Horas Lentas'))

  expect(screen.getByRole('status').textContent).toBe(
    'Não deu para salvar agora. Tente de novo daqui a pouco.',
  )
  expect(toggle('As Horas Lentas').getAttribute('aria-pressed')).toBe('false')
})

it('has no toggle before the script', () => {
  render(<GalleryScreen gallery={GALLERY} search={{}} />)

  expect(screen.queryByRole('button', { name: 'Quero ver' })).toBeNull()
  expect(
    within(item('Sal & Ferrugem')).getByText('Na minha lista'),
  ).toBeTruthy()
})

it('offers no Quero ver on a film she rated, and one on her list still comes off (#1558)', () => {
  screenWith(answering())

  expect(
    within(item('O Farol de Areia')).queryByRole('button', {
      name: 'Quero ver',
    }),
  ).toBeNull()
  expect(toggle('Cais').getAttribute('aria-pressed')).toBe('true')
})

it('a poster the sheet stamped later says the sheet’s list, not the toggle’s (#1695)', async () => {
  const send = answering({ watchlist: 'filmes' })
  const props = {
    search: {},
    sendSeen: vi.fn<(form: FormData) => Promise<SeenAnswer>>(),
    sendWatchlist: send,
  }
  const { rerender } = render(<GalleryScreen gallery={GALLERY} {...props} />)
  await userEvent.click(toggle('As Horas Lentas'))
  expect(
    within(item('As Horas Lentas')).getByText('Na minha lista'),
  ).toBeTruthy()

  // Then she took it off in the film's sheet: the cache's poster says so.
  const [first, ...rest] = GALLERY.films
  rerender(
    <GalleryScreen
      gallery={{ ...GALLERY, films: [{ ...first!, watchlist: null }, ...rest] }}
      {...props}
    />,
  )
  expect(
    within(item('As Horas Lentas')).queryByText('Na minha lista'),
  ).toBeNull()
})
