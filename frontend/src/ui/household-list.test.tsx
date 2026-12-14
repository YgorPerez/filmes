// @vitest-environment jsdom
// The Lista da Casa (#502): its section on the Casa's page and the
// "Queremos ver" pills of the Cartaz card and the film sheet.
import '#/ui/mutation.fixture'
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { Billboard } from './billboard'
import { BillboardCard } from './billboard-card'
import { MODEL } from './billboard.fixture'
import { HouseholdScreen } from './household'
import { HouseholdListPanel } from './household-list'
import { WANTED_COPY } from './household-list.copy'
import { HOUSEHOLD } from './households.fixture'
import {
  CardWantedToggle,
  SheetWantedToggle,
  WantedToggle,
} from './household-list-toggle'
import { CardWanted, SheetWanted } from './household-list-wanted'
import { CASA_LIST, LIST_SECTION, VOLEI_LIST } from './household-list.fixture'
import type { SearchAnswer } from './kit/film-search'

const FOUND: SearchAnswer = {
  query: 'casa',
  found: {
    query: 'casa',
    people: [],
    genres: [],
    shows: [],
    series: [],
    films: [
      {
        id: 'tt9000602',
        title: 'Casa Cheia',
        year: 2021,
        votes: 1200,
        rating: 7.4,
        directors: [],
        brTitle: null,
        originalTitle: null,
        exact: true,
      },
    ],
  },
}

vi.mock('./kit/film-search', async (actual) => ({
  ...(await actual<typeof import('./kit/film-search')>()),
  searchFilms: () => Promise.resolve(FOUND),
}))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const fields = (form: HTMLFormElement) =>
  Object.fromEntries(new FormData(form) as unknown as [string, string][])

describe('HouseholdListPanel', () => {
  it('lists the films with who put them, each with Tirar', () => {
    render(
      <HouseholdListPanel household="casa-do-bruno" section={LIST_SECTION} />,
    )
    const items = screen.getAllByRole('listitem')
    expect(items.map((li) => li.textContent)).toEqual([
      // The row's quiet Tirar, then its confirmation (#1428).
      'Piada Pronta (2019)Teo pôs em 20 nov 2026Tirar Piada ProntaTirar Piada Pronta da lista',
      'Jardim Suspenso (2017)Bruno pôs em 2 nov 2026Tirar Jardim SuspensoTirar Jardim Suspenso da lista',
    ])
    const form = screen.getByRole('form', {
      name: 'Tirar Piada Pronta da lista',
    }) as HTMLFormElement
    expect(form.getAttribute('action')).toBe('/casas/casa-do-bruno/lista')
    expect(fields(form)).toEqual({ acao: 'tirar', filme: 'tt9005602' })
    const add = screen.getByRole('form', {
      name: 'Pôr um filme em Queremos ver',
    }) as HTMLFormElement
    expect(add.getAttribute('action')).toBe('/casas/casa-do-bruno/lista')
    expect(fields(add)).toMatchObject({ acao: 'por', filme: '' })
    expect(screen.getByLabelText('Filme para Queremos ver')).toBeTruthy()
  })
})

describe('HouseholdListPanel, more', () => {
  it('says what the last post did, and when the list cannot open', () => {
    const { rerender } = render(
      <HouseholdListPanel
        household="c"
        section={LIST_SECTION}
        notice="posto"
      />,
    )
    expect(screen.getByRole('status').textContent).toBe('Filme posto na lista.')
    rerender(
      <HouseholdListPanel
        household="c"
        section={LIST_SECTION}
        notice="falha"
      />,
    )
    expect(screen.getByRole('alert').textContent).toContain('mudar a lista')
    rerender(
      <HouseholdListPanel
        household="c"
        section={LIST_SECTION}
        notice="filme"
      />,
    )
    expect(screen.getByRole('alert').textContent).toBe(
      'Escolha um filme da busca.',
    )
    rerender(<HouseholdListPanel household="c" section={null} />)
    expect(screen.getByRole('alert').textContent).toContain('abrir a lista')
    expect(screen.queryByRole('form')).toBeNull()
  })
})

describe('WantedToggle', () => {
  it('is a pressed pill while the film is on the Casa’s list', () => {
    render(
      <WantedToggle lists={[CASA_LIST]} film="tt9000301" back="/sessoes/x" />,
    )
    const pill = screen.getByRole('button', {
      name: 'Tirar da lista de Casa do Bruno',
    })
    expect(pill.getAttribute('aria-pressed')).toBe('true')
    expect(pill.textContent).toBe('Queremos ver')
    expect(fields(pill.closest('form')!)).toEqual({
      acao: 'tirar',
      filme: 'tt9000301',
      volta: '/sessoes/x',
    })
  })

  it('names each Casa when there are several, and nothing without one', () => {
    const { rerender } = render(
      <WantedToggle
        lists={[CASA_LIST, VOLEI_LIST]}
        film="tt9000302"
        back="/s"
      />,
    )
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual([
      'Queremos ver · Casa do Bruno',
      'Queremos ver · Vôlei de domingo',
    ])
    rerender(<WantedToggle lists={[]} film="tt9000302" back="/s" />)
    expect(screen.queryByRole('button')).toBeNull()
  })
})

describe('a pill once the JavaScript is in', () => {
  const answering = (to: string) =>
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ to }))),
    )
  it('flips in place when the server took it', async () => {
    answering('/sessoes/x')
    render(
      <WantedToggle lists={[CASA_LIST]} film="tt9000302" back="/sessoes/x" />,
    )
    await userEvent.click(screen.getByRole('button'))
    await waitFor(() =>
      expect(screen.getByRole('button').getAttribute('aria-pressed')).toBe(
        'true',
      ),
    )
    expect(fields(screen.getByRole('button').closest('form')!).acao).toBe(
      'tirar',
    )
  })

  it('goes to the Casa’s page when it failed', async () => {
    answering('/casas/casa-do-bruno?lista=falha')
    const router = createRouter({
      routeTree: createRootRoute({
        component: () => (
          <WantedToggle
            lists={[CASA_LIST]}
            film="tt9000302"
            back="/sessoes/x"
          />
        ),
      }),
      history: createMemoryHistory({ initialEntries: ['/sessoes/x'] }),
    })
    render(<RouterProvider router={router} />)
    await userEvent.click(await screen.findByRole('button'))
    await waitFor(() =>
      expect(router.state.location.href).toBe(
        '/casas/casa-do-bruno?lista=falha',
      ),
    )
    expect(screen.getByRole('button').getAttribute('aria-pressed')).toBe(
      'false',
    )
  })
})

describe('the pills a page gives', () => {
  it('shows a card’s only under its page’s lists', () => {
    const { rerender } = render(<CardWantedToggle film="tt9000302" />)
    expect(screen.queryByRole('button')).toBeNull()
    rerender(
      <CardWanted.Provider value={{ lists: [CASA_LIST], back: '/sessoes/x' }}>
        <CardWantedToggle film="tt9000302" />
      </CardWanted.Provider>,
    )
    expect(
      screen.getByRole('button').closest('form')?.getAttribute('action'),
    ).toBe('/casas/casa-do-bruno/lista')
  })

  it('posts the sheet’s to the link, with its fields', () => {
    const { rerender } = render(<SheetWantedToggle film="tt9000302" />)
    expect(screen.queryByRole('button')).toBeNull()
    rerender(
      <SheetWanted.Provider
        value={{
          list: CASA_LIST,
          link: { session: 's', token: 'k', person: 'teo' },
          back: '/participar?x',
        }}
      >
        <SheetWantedToggle film="tt9000302" />
      </SheetWanted.Provider>,
    )
    const form = within(document.body).getByRole('button').closest('form')!
    expect(form.getAttribute('action')).toBe('/participar/lista')
    expect(fields(form)).toEqual({
      acao: 'por',
      filme: 'tt9000302',
      volta: '/participar?x',
      sessao: 's',
      chave: 'k',
      presente: 'teo',
    })
  })
})

describe('the pills of a Cartaz in reply', () => {
  const cartaz = () =>
    render(
      <CardWanted.Provider value={{ lists: [CASA_LIST], back: '/sessoes/x' }}>
        <Billboard billboard={MODEL} />
      </CardWanted.Provider>,
    )
  /** The film sheet the first card's poster opens (#1533), where the
   * pill lives now. */
  const sheet = async () => {
    await userEvent.click(
      within(screen.getAllByRole('article')[0]!).getByRole('button', {
        name: /^Fatos de cada um sobre/,
      }),
    )
    return within(screen.getByRole('dialog', { name: 'Filme' }))
  }
  const pill = async () =>
    (await sheet()).getByRole<HTMLButtonElement>('button', {
      name: /Pôr na lista/,
    })

  it('post by a form after the reply form, never one inside it', async () => {
    const { container } = cartaz()
    const button = await pill()
    expect(container.querySelectorAll('form form')).toHaveLength(0)
    expect(document.querySelectorAll('form form')).toHaveLength(0)
    const form = button.form!
    expect(form.getAttribute('action')).toBe('/casas/casa-do-bruno/lista')
    expect(form.closest('form[aria-label="Cartaz"]')).toBeNull()
    expect(fields(form)).toEqual({
      acao: 'por',
      filme: MODEL.films[0]!.id,
      volta: '/sessoes/x',
    })
  })

  it('flip in place when the server took it, without sending the reply', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(
      async () => new Response(JSON.stringify({ to: '/sessoes/x' })),
    )
    vi.stubGlobal('fetch', fetch)
    cartaz()
    await userEvent.click(await pill())
    await waitFor(() =>
      expect(
        within(screen.getByRole('dialog', { name: 'Filme' }))
          .getByRole('button', { name: /Tirar da lista/ })
          .getAttribute('aria-pressed'),
      ).toBe('true'),
    )
    expect(fetch).toHaveBeenCalledExactlyOnceWith(
      'http://localhost:3000/casas/casa-do-bruno/lista',
      expect.anything(),
    )
  })
})

describe('where the list shows', () => {
  it('sits after the members and the Serviços, before the Sessões and the folds', () => {
    render(
      <HouseholdScreen
        household={HOUSEHOLD}
        self="bruno"
        list={{ section: LIST_SECTION }}
      />,
    )
    const titles = screen
      .getAllByRole('heading', { level: 2 })
      .map((h) => h.textContent)
    expect(titles).toEqual([
      'Quem está',
      'Serviços',
      'Queremos ver',
      'Sessões da Casa',
    ])
  })

  it('says the Casa’s line on the Cartaz card', () => {
    const film = {
      ...MODEL.films[0]!,
      householdList: 'na lista da Casa (Iara pôs)',
    }
    render(<BillboardCard film={film} people={MODEL.attendees} first />)
    expect(screen.getByText('na lista da Casa (Iara pôs)')).toBeTruthy()
  })

  it('names a film with no year by its title alone', () => {
    expect(WANTED_COPY.year(null)).toBe('')
  })

  it('says a Tirar and a Pôr are running while they post', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise<Response>(() => {})),
    )
    render(
      <HouseholdListPanel household="casa-do-bruno" section={LIST_SECTION} />,
    )
    await userEvent.click(
      screen.getByRole('button', { name: 'Tirar Piada Pronta da lista' }),
    )
    expect(await screen.findAllByText('Salvando…')).toHaveLength(1)
    ;(
      screen.getByRole('form', {
        name: 'Pôr um filme em Queremos ver',
      }) as HTMLFormElement
    ).requestSubmit()
    await waitFor(() =>
      expect(screen.getAllByText('Salvando…')).toHaveLength(2),
    )
  })
})

it('turns Pôr na lista velvet once a film is picked (#1282)', async () => {
  const user = userEvent.setup()
  render(
    <HouseholdListPanel household="casa-do-bruno" section={LIST_SECTION} />,
  )
  const form = screen.getByRole('form', {
    name: 'Pôr um filme em Queremos ver',
  })
  const add = () => within(form).getByRole('button', { name: /Pôr na lista/ })
  expect(add().className).not.toContain('bg-brand')
  await user.type(within(form).getByRole('combobox'), 'casa')
  await user.click(
    await within(form).findByRole('option', { name: /^Casa Cheia/ }),
  )
  expect(add().className).toContain('bg-brand')
})

it('the search says who of the Casa saw a film (#1104)', () => {
  const on = '8 dez 2026'
  expect(WANTED_COPY.seen('all', on)).toBe('vocês viram em 8 dez 2026')
  expect(WANTED_COPY.seen([null], on)).toBe('você viu em 8 dez 2026')
  expect(WANTED_COPY.seen(['Iara'], on)).toBe('Iara viu em 8 dez 2026')
  expect(WANTED_COPY.seen(['Iara', null, 'Teo'], on)).toBe(
    'você, Iara e Teo viram em 8 dez 2026',
  )
})
