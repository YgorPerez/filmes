// @vitest-environment happy-dom
// The Galeria's "Quero ver" (#566): the toggle in a poster's "…" menu, the
// "Na minha lista" mark it leaves, and, for a film only an import brought,
// the service where she removes it in place of the toggle.
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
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
): GalleryView['films'][number] => ({
  id,
  title,
  year: 2020,
  rating: null,
  poster: null,
  seen: null,
  watchlist,
})

const GALLERY: GalleryView = {
  films: [
    film('tt9000104', 'As Horas Lentas', null),
    film('tt9000301', 'Jardim Suspenso', 'Letterboxd'),
    film('tt9000105', 'Sal & Ferrugem', 'filmes'),
  ],
  total: 3,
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

describe('the Galeria’s Quero ver', () => {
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

  it('puts a film on her list and takes it off, from the “…” menu', async () => {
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

  it('names the service of a film only an import brought, with no toggle', () => {
    screenWith(answering())

    expect(
      within(item('Jardim Suspenso')).queryByRole('button', {
        name: 'Quero ver',
      }),
    ).toBeNull()
    expect(
      within(item('Jardim Suspenso')).getByText('Na sua lista do Letterboxd'),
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
      'Não deu para gravar agora. Tente de novo daqui a pouco.',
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
})
