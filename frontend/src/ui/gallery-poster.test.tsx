// @vitest-environment happy-dom
// The Galeria's one-tap Já vi (#562): the strip a poster's "Já vi" opens,
// what it posts, the JÁ VI stamp it leaves, "Desfazer", and the "…" menu.
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vite-plus/test'
import type { SeenAnswer } from '#/content/gallery-seen'
import type { GalleryView } from '#/platform/gallery'
import { GalleryScreen } from './gallery'
import { GALLERY_OPTIONS } from './gallery.fixture'

afterEach(cleanup)

const GALLERY: GalleryView = {
  films: [
    {
      id: 'tt9000104',
      title: 'As Horas Lentas',
      year: 2021,
      rating: '7,4',
      poster: null,
      seen: null,
      watchlist: null,
    },
    {
      id: 'tt9000101',
      title: 'O Farol de Areia',
      year: 2012,
      rating: null,
      poster: null,
      seen: 10,
      watchlist: null,
    },
    {
      id: 'tt9000105',
      title: 'Sal & Ferrugem',
      year: 2023,
      rating: null,
      poster: null,
      seen: 'seen',
      watchlist: null,
    },
  ],
  total: 3,
  more: false,
  options: GALLERY_OPTIONS,
}

/** The poster whose tape is the link named `title (year)`. */
const item = (title: string) =>
  within(screen.getByRole('list', { name: 'Filmes' }))
    .getByRole('link', { name: new RegExp(`^${title} \\(`) })
    .closest('li')!

const seenButton = (title: string) =>
  within(item(title)).getByRole('button', { name: /^Já vi/ })

/** What each post sent, as name=value pairs. */
const sent = (send: ReturnType<typeof vi.fn>) =>
  send.mock.calls.map(([form]) => [...(form as FormData).entries()])

const answering = (...answers: SeenAnswer[]) => {
  const send = vi.fn<(form: FormData) => Promise<SeenAnswer>>()
  for (const answer of answers) send.mockResolvedValueOnce(answer)
  return send
}

// the Galeria’s Já vi:
it('stamps the films she has seen, with the Nota', () => {
  render(
    <GalleryScreen
      gallery={GALLERY}
      search={{}}
      sendSeen={vi.fn<(form: FormData) => Promise<SeenAnswer>>()}
    />,
  )

  expect(
    within(item('O Farol de Areia')).getByText('Já vi · 10 de 10'),
  ).toBeTruthy()
  expect(
    within(item('Sal & Ferrugem')).getByText('Já vi', { selector: 'span' }),
  ).toBeTruthy()
  expect(within(item('As Horas Lentas')).queryByText(/^Já vi ·/)).toBeNull()
  expect(seenButton('O Farol de Areia').getAttribute('aria-label')).toBe(
    'Já vi O Farol de Areia: nota 10 de 10',
  )
})

it('draws Já vi the same on a film she rated and one she has not seen (#1651)', () => {
  render(
    <GalleryScreen
      gallery={GALLERY}
      search={{}}
      sendSeen={vi.fn<(form: FormData) => Promise<SeenAnswer>>()}
    />,
  )
  const drawing = (title: string) =>
    seenButton(title).querySelector('svg')!.innerHTML

  expect(drawing('O Farol de Areia')).toBe(drawing('As Horas Lentas'))
  expect(drawing('Sal & Ferrugem')).toBe(drawing('As Horas Lentas'))
})

it('rates a film with one tap on the strip, stamps it, and Desfazer takes it back', async () => {
  const send = answering(
    { mark: 8, undo: ['seen:vistos:abc123abc123'] },
    { mark: null, undo: [] },
  )
  render(<GalleryScreen gallery={GALLERY} search={{}} sendSeen={send} />)

  await userEvent.click(seenButton('As Horas Lentas'))
  const strip = screen.getByRole('dialog', { name: 'Nota de As Horas Lentas' })
  await userEvent.click(within(strip).getByRole('button', { name: 'Nota 8' }))

  expect(sent(send)).toEqual([
    [
      ['filme', 'tt9000104'],
      ['nota', '8'],
    ],
  ])
  expect(screen.queryByRole('dialog', { name: /^Nota de / })).toBeNull()
  expect(
    within(item('As Horas Lentas')).getByText('Já vi · 8 de 10'),
  ).toBeTruthy()

  await userEvent.click(
    within(item('As Horas Lentas')).getByRole('button', { name: 'Desfazer' }),
  )
  expect(sent(send)[1]).toEqual([['desfazer', 'seen:vistos:abc123abc123']])
  expect(
    within(item('As Horas Lentas')).queryByText(/^Já vi/, {
      selector: 'span',
    }),
  ).toBeNull()
  expect(
    within(item('As Horas Lentas')).queryByRole('button', {
      name: 'Desfazer',
    }),
  ).toBeNull()
})

it('a poster the sheet stamped later says the sheet’s mark, not the strip’s (#1695)', async () => {
  const send = answering({ mark: 8, undo: ['seen:vistos:abc123abc123'] })
  const { rerender } = render(
    <GalleryScreen gallery={GALLERY} search={{}} sendSeen={send} />,
  )
  await userEvent.click(seenButton('As Horas Lentas'))
  await userEvent.click(screen.getByRole('button', { name: 'Nota 8' }))
  expect(
    within(item('As Horas Lentas')).getByText('Já vi · 8 de 10'),
  ).toBeTruthy()

  // Then she gave it 9 in the film's sheet: the cache's poster says so.
  const [first, ...rest] = GALLERY.films
  rerender(
    <GalleryScreen
      gallery={{ ...GALLERY, films: [{ ...first!, seen: 9 }, ...rest] }}
      search={{}}
      sendSeen={send}
    />,
  )
  expect(
    within(item('As Horas Lentas')).getByText('Já vi · 9 de 10'),
  ).toBeTruthy()
  // The strip's Desfazer was of the 8, which is no more.
  expect(
    within(item('As Horas Lentas')).queryByRole('button', {
      name: 'Desfazer',
    }),
  ).toBeNull()
})

it('offers no "Vi, sem nota" nor "Já vi, mas reveria": seen is said with a Nota (#1542)', async () => {
  const send = answering({ mark: 8, undo: [] })
  render(<GalleryScreen gallery={GALLERY} search={{}} sendSeen={send} />)

  await userEvent.click(seenButton('As Horas Lentas'))
  expect(screen.queryByRole('button', { name: 'Vi, sem nota' })).toBeNull()
  expect(
    screen.queryByRole('button', { name: 'Já vi, mas reveria' }),
  ).toBeNull()
})

it('says why when nothing was written, and leaves the poster as it was', async () => {
  const send = answering({ error: 'indisponivel' })
  render(<GalleryScreen gallery={GALLERY} search={{}} sendSeen={send} />)

  await userEvent.click(seenButton('As Horas Lentas'))
  await userEvent.click(screen.getByRole('button', { name: 'Nota 3' }))

  expect(screen.getByRole('status').textContent).toBe(
    'Não deu para salvar agora. Tente de novo daqui a pouco.',
  )
  expect(
    within(item('As Horas Lentas')).queryByText(/^Já vi/, {
      selector: 'span',
    }),
  ).toBeNull()
})

it('has no Já vi before the script, and the “…” menu opens the film’s page', async () => {
  render(<GalleryScreen gallery={GALLERY} search={{}} />)

  expect(
    within(item('As Horas Lentas')).queryByRole('button', {
      name: /^Já vi/,
    }),
  ).toBeNull()
  const menu = within(item('As Horas Lentas'))
    .getByText('Mais ações')
    .closest('details')!
  // Closed, the menu has no rows at all (#1043).
  expect(within(menu).queryByRole('link')).toBeNull()
  await userEvent.click(within(menu).getByText('Mais ações'))
  expect(
    (
      await within(menu).findByRole('link', {
        name: 'Abrir a página do filme',
      })
    ).getAttribute('href'),
  ).toBe('/filme/tt9000104')
})
