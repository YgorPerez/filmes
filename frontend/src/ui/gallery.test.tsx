// @vitest-environment happy-dom
// The Galeria as the Dono browses it (#556): the posters, the count, the
// filters (a plain GET form, read back by the route's own parser), and the
// next page, which the grid asks for as its end comes in sight or "Mais
// filmes" asks for by hand (#894).
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import type { GallerySearch } from '#/content/gallery-search'
import type { GalleryView } from '#/platform/gallery'
import { GalleryScreen } from './gallery'

vi.mock('#/content/gallery', () => ({
  readFilterItems: async ({
    data,
  }: {
    data: { field: string; query: string }
  }) => {
    const items = [
      ['sagas', 'Q1', 'Trilogia do Cais'],
      ['composers', 'Q2', 'Joana Brito'],
      ['studios', 'Q3', 'Estúdio Aurora'],
    ] as const
    return items.flatMap(([field, id, label]) =>
      field === data.field && id === data.query ? [{ id, label }] : [],
    )
  },
  readGalleryCount: vi.fn<() => Promise<number>>(async () => 3),
}))

afterEach(cleanup)

const OPTIONS: GalleryView['options'] = {
  genres: [
    { id: 'Drama', label: 'Drama', films: 40 },
    { id: 'Comedy', label: 'Comédia', films: 12 },
  ],
  countries: [{ id: 'Q155', label: 'Brasil', films: 30 }],
  languages: [{ id: 'Q5146', label: 'português', films: 28 }],
  moods: ['leve', 'pra rir', 'assustador', 'conhecido'],
  services: [
    { id: 8, name: 'Netflix' },
    { id: 337, name: 'Disney+' },
  ],
  curatedLists: [],
  awards: [],
  topRated: { size: 250, minVotes: 25000 },
  tags: [],
  serviceRow: [],
}

const GALLERY: GalleryView = {
  films: [
    {
      id: 'tt9000104',
      title: 'As Horas Lentas',
      year: 2021,
      rating: '7,4',
      poster: 'https://image.tmdb.org/t/p/w342/hOrAsLeNtAs9104.jpg',
      seen: null,
      watchlist: null,
    },
    {
      id: 'tt9000105',
      title: 'Sal & Ferrugem',
      year: 2023,
      rating: null,
      poster: null,
      seen: null,
      watchlist: null,
    },
  ],
  total: 1234,
  more: true,
  options: OPTIONS,
}

const grid = () => screen.getByRole('list', { name: 'Filmes' })

/** The route's next page: nothing on the way, nothing failed. */
const nextPage = (state: { loading?: boolean; failed?: boolean } = {}) => ({
  more: vi.fn<() => void>(),
  loading: state.loading ?? false,
  failed: state.failed ?? false,
})

/** The filters' plain form, in its closed disclosure before the script:
 * hidden until "Filtros" opens it. */
const filters = () =>
  screen.getByRole('search', { name: 'Filtros', hidden: true })

// GalleryScreen:
it('shows each film as a poster that opens its page, with the year and the IMDb', () => {
  render(<GalleryScreen gallery={GALLERY} search={{}} />)

  // The tapes; each poster's "…" menu has the film's page too.
  const links = within(grid()).getAllByRole('link', { name: /\(\d{4}\)$/ })
  expect(
    links.map((a) => [a.getAttribute('aria-label'), a.getAttribute('href')]),
  ).toEqual([
    ['As Horas Lentas (2021)', '/filme/tt9000104'],
    ['Sal & Ferrugem (2023)', '/filme/tt9000105'],
  ])
  expect(within(links[0]!).getByText('2021 · 7,4 IMDb')).toBeTruthy()
  // No poster: the title on the cover.
  expect(within(links[1]!).getAllByText('Sal & Ferrugem')).toHaveLength(2)
  expect(screen.getByText('1.234')).toBeTruthy()
})

it('under the Nota prevista order, shows the previsto with its confidence in place of the IMDb (#1703)', () => {
  const predicted: GalleryView = {
    ...GALLERY,
    films: GALLERY.films.map((film, i) =>
      i === 0 ? { ...film, predicted: { value: 8.5, confidence: 0.8 } } : film,
    ),
  }
  render(<GalleryScreen gallery={predicted} search={{ ordem: 'prevista' }} />)

  const links = within(grid()).getAllByRole('link', { name: /\(\d{4}\)$/ })
  expect(within(links[0]!).queryByText(/IMDb/)).toBeNull()
  expect(within(links[0]!).getByText('previsto 8,5 · 80%')).toBeTruthy()
  // A film with no Nota prevista, last, keeps its year.
  expect(within(links[1]!).getByText('2023')).toBeTruthy()
})

it('says the Notas previstas are being computed while the page is Mais votados (#1703)', () => {
  render(
    <GalleryScreen
      gallery={{ ...GALLERY, computing: true }}
      search={{ ordem: 'prevista' }}
    />,
  )

  expect(
    screen.getByText(
      'Calculando suas Notas previstas. Enquanto isso, os mais votados.',
    ),
  ).toBeTruthy()
  expect(screen.queryByText(/Ordem pela nota segura/)).toBeNull()
})

it('explains the vote floor under IMDb rating order, unless the address sets one', () => {
  const { rerender } = render(
    <GalleryScreen gallery={GALLERY} search={{ ordem: 'nota' }} />,
  )

  expect(
    screen.getByText(
      'Da maior para a menor nota do IMDb, só filmes com 25 mil votos ou mais',
    ),
  ).toBeTruthy()

  rerender(
    <GalleryScreen gallery={GALLERY} search={{ ordem: 'nota', votos: 1000 }} />,
  )
  expect(screen.getByText('Da maior para a menor nota do IMDb.')).toBeTruthy()
})

it('names the filters from a link and removes only the tapped chip', async () => {
  const onSearch = vi.fn<(next: GallerySearch) => void>()
  render(
    <GalleryScreen
      gallery={GALLERY}
      search={{ saga: 'Q1', compositor: 'Q2', 'sem-estudio': 'Q3' }}
      onSearch={onSearch}
    />,
  )
  const remove = await screen.findByRole('button', {
    name: 'Tirar sem Estúdio Aurora',
  })
  expect(
    screen.getByRole('button', { name: 'Tirar Trilogia do Cais' }),
  ).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Tirar Joana Brito' })).toBeTruthy()
  await userEvent.click(remove)
  expect(onSearch).toHaveBeenLastCalledWith({ saga: 'Q1', compositor: 'Q2' })
  await userEvent.click(screen.getByRole('button', { name: /^Mais filtros/ }))
  for (const name of ['Buscar saga', 'Buscar compositor', 'Buscar estúdio'])
    expect(screen.getByLabelText(name)).toBeTruthy()
})

it('keeps the header and the band while a change of filters comes, the grid waiting (#1040)', () => {
  render(
    <GalleryScreen
      gallery={GALLERY}
      search={{ genero: 'Drama' }}
      onSearch={() => {}}
      pending
    />,
  )
  expect(screen.getByRole('heading', { name: 'Explorar' })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Tirar Drama' })).toBeTruthy()
  expect(screen.getByText('Contando os filmes…')).toBeTruthy()
  expect(screen.queryByText('1.234')).toBeNull()
  expect(screen.queryByRole('list', { name: 'Filmes' })).toBeNull()
})

it('asks for the next page once the end of the grid is in sight', () => {
  const more = nextPage()
  render(<GalleryScreen gallery={GALLERY} more={more} search={{}} />)

  expect(more.more).toHaveBeenCalled()
})

it('asks for the next page by “Mais filmes”, and has none on the last page', async () => {
  const more = nextPage({ failed: true })
  const { rerender } = render(
    <GalleryScreen
      gallery={GALLERY}
      more={more}
      search={{ genero: 'Drama' }}
    />,
  )
  // A page that failed waits for the button, which says why.
  expect(more.more).not.toHaveBeenCalled()
  expect(screen.getByRole('status').textContent).toBe(
    'Não deu para trazer mais filmes.',
  )
  await userEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }))
  expect(more.more).toHaveBeenCalledOnce()

  rerender(
    <GalleryScreen
      gallery={GALLERY}
      more={nextPage({ loading: true })}
      search={{ genero: 'Drama' }}
    />,
  )
  expect(screen.getByRole('status').textContent).toBe('Carregando mais filmes…')
  expect(
    screen
      .getByRole('button', { name: 'Mais filmes' })
      .getAttribute('aria-disabled'),
  ).toBe('true')

  rerender(
    <GalleryScreen
      gallery={{ ...GALLERY, more: false }}
      more={nextPage()}
      search={{ genero: 'Drama' }}
    />,
  )
  expect(
    screen.queryByRole('button', { name: /Mais filmes|Carregando/ }),
  ).toBeNull()
})

it('keeps a vote count the address asks for outside the choices', () => {
  render(<GalleryScreen gallery={GALLERY} search={{ votos: 500 }} />)
  const votes = within(filters()).getByLabelText('Votos no IMDb')

  expect(votes).toHaveProperty('value', '500')
  expect(
    within(votes).getByRole('option', {
      name: '500 ou mais',
      hidden: true,
    }),
  ).toBeTruthy()
})

it('has “Os 250 de maior nota” among the shelves only, carried along by the form when on', () => {
  render(
    <GalleryScreen
      gallery={GALLERY}
      search={{ maior_nota: 'sim', ordem: 'nota' }}
    />,
  )
  const form = filters()

  expect(
    within(form).queryByRole('checkbox', {
      name: 'Os 250 de maior nota',
      hidden: true,
    }),
  ).toBeNull()
  expect(
    screen
      .getByRole('navigation', { name: 'Destaques' })
      .querySelector('[aria-current="page"]')?.textContent,
  ).toBe('Os 250 de maior nota')
  expect(new FormData(form as HTMLFormElement).get('maior_nota')).toBe('sim')
})

it('says when no film passes, with a way back to the whole Galeria', () => {
  render(
    <GalleryScreen
      gallery={{ ...GALLERY, films: [], total: 0, more: false }}
      search={{ nota: 9 }}
    />,
  )

  expect(screen.getByText('Nenhum filme com esses filtros')).toBeTruthy()
  // The empty answer's link, and the filters panel's own.
  expect(
    screen
      .getAllByRole('link', { name: 'Tirar os filtros', hidden: true })
      .map((link) => link.getAttribute('href')),
  ).toEqual(['/explorar', '/explorar'])
  expect(screen.getByText('0')).toBeTruthy()
})

describe('under a streaming service (#559)', () => {
  const looked = (stopped: boolean): GalleryView => ({
    ...GALLERY,
    streaming: { looked: 200, stopped },
  })

  it('says how far it looked in place of the count, and only “Procurar mais” looks further', async () => {
    const more = nextPage()
    render(
      <GalleryScreen
        gallery={looked(true)}
        more={more}
        search={{ servico: '8' }}
      />,
    )

    expect(
      screen.getByText('Procurei nos 200 mais votados com esses filtros'),
    ).toBeTruthy()
    expect(screen.queryByText('1.234')).toBeNull()
    // Each look asks TMDB for 200 films: scrolling does not.
    expect(more.more).not.toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: 'Mais filmes' })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Procurar mais' }))
    expect(more.more).toHaveBeenCalledOnce()
  })

  it('names the order it looked in', () => {
    render(
      <GalleryScreen
        gallery={looked(true)}
        search={{ servico: '8', ordem: 'ano' }}
      />,
    )

    expect(
      screen.getByText('Procurei nos 200 mais novos com esses filtros'),
    ).toBeTruthy()
  })

  it('a full page is “Mais filmes”, as without the filter', () => {
    const more = nextPage()
    render(
      <GalleryScreen
        gallery={looked(false)}
        more={more}
        search={{ servico: '8' }}
      />,
    )

    expect(screen.getByRole('button', { name: 'Mais filmes' })).toBeTruthy()
    expect(more.more).toHaveBeenCalled()
  })

  it('with nothing found yet, says so and still looks further', () => {
    render(
      <GalleryScreen
        gallery={{ ...looked(true), films: [] }}
        more={nextPage()}
        search={{ servico: '8' }}
      />,
    )

    expect(
      screen.getByText('Nenhum filme nesses serviços até aqui'),
    ).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Procurar mais' })).toBeTruthy()
  })

  it('shows the engine’s warning when the filter is off', () => {
    render(
      <GalleryScreen
        gallery={{
          ...GALLERY,
          warnings: ['O filtro de streaming não vale agora.'],
        }}
        search={{ servico: '8' }}
      />,
    )

    expect(screen.getByRole('status').textContent).toBe(
      'O filtro de streaming não vale agora.',
    )
    expect(screen.getByText('1.234')).toBeTruthy()
  })
})

describe('Filmes / Séries (#531)', () => {
  const SHOWS: GalleryView = {
    ...GALLERY,
    films: [
      {
        id: 'tt9050701',
        title: 'Vila Serena',
        year: 2019,
        rating: '8,4',
        poster: null,
        seen: null,
        watchlist: null,
      },
    ],
    total: 3,
    more: false,
  }
  const kinds = () =>
    screen.getByRole('navigation', { name: 'Filmes ou séries' })

  it('switches by link, films marked as the current page with no kind', () => {
    render(<GalleryScreen gallery={GALLERY} search={{ genero: 'Drama' }} />)

    const films = within(kinds()).getByRole('link', { name: 'Filmes' })
    const shows = within(kinds()).getByRole('link', { name: 'Séries' })
    expect(films.getAttribute('aria-current')).toBe('page')
    expect(shows.getAttribute('aria-current')).toBeNull()
    expect(shows.getAttribute('href')).toBe('/explorar?tipo=serie&genero=Drama')
  })

  it('counts and names the Séries, and the filters keep the kind', async () => {
    const onSearch = vi.fn<(next: GallerySearch, replace?: boolean) => void>()
    render(
      <GalleryScreen
        gallery={SHOWS}
        search={{ tipo: 'serie' }}
        onSearch={onSearch}
      />,
    )

    expect(screen.getByText('3')).toBeTruthy()
    // No shelves of film prizes (#1043).
    expect(screen.queryByRole('navigation', { name: 'Prateleiras' })).toBeNull()
    expect(
      within(screen.getByRole('list', { name: 'Séries' })).getByRole('link', {
        name: 'Vila Serena (2019)',
      }),
    ).toBeTruthy()
    expect(
      within(kinds())
        .getByRole('link', { name: 'Séries' })
        .getAttribute('aria-current'),
    ).toBe('page')
    // The band's word for the sheet's button is the page's kind.
    await userEvent.click(screen.getByRole('button', { name: /^Mais filtros/ }))
    expect(
      screen
        .getByRole('dialog', { name: 'Mais filtros' })
        .querySelector('footer')?.textContent,
    ).toMatch(/séries|Contando/)
    await userEvent.click(screen.getByRole('button', { name: 'Fechar' }))
    await userEvent.click(within(kinds()).getByRole('link', { name: 'Filmes' }))
    expect(onSearch).toHaveBeenLastCalledWith({})
  })

  it('with no series passing, the way back keeps the Séries', () => {
    render(
      <GalleryScreen
        gallery={{ ...SHOWS, films: [], total: 0 }}
        search={{ tipo: 'serie', nota: 9 }}
      />,
    )

    expect(screen.getByText('Nenhuma série com esses filtros')).toBeTruthy()
    for (const link of screen.getAllByRole('link', {
      name: 'Tirar os filtros',
      hidden: true,
    }))
      expect(link.getAttribute('href')).toBe('/explorar?tipo=serie')
  })
})

describe('Explorar (#1478)', () => {
  it('searches by title as she types, in place of the address, on top of the filters', async () => {
    const onSearch = vi.fn<(next: GallerySearch, replace?: boolean) => void>()
    render(
      <GalleryScreen
        gallery={GALLERY}
        search={{ genero: 'Drama' }}
        onSearch={onSearch}
      />,
    )
    await userEvent.type(
      screen.getByRole('searchbox', { name: 'Buscar no Catálogo' }),
      'horas{Enter}',
    )
    expect(onSearch).toHaveBeenLastCalledWith(
      { genero: 'Drama', q: 'horas' },
      true,
    )
  })

  it('names the people the search finds over the covers', () => {
    render(
      <GalleryScreen
        gallery={{
          ...GALLERY,
          people: [{ id: 'Q9000201', name: 'Helena Prado', role: 'director' }],
        }}
        search={{ q: 'helena' }}
      />,
    )
    const person = within(
      screen.getByRole('navigation', { name: 'Pessoas' }),
    ).getByRole('link')
    expect(person.getAttribute('href')).toBe('/nome/Q9000201')
    expect(person.textContent).toBe('Helena Pradodireção')
  })

  it('with the search and the filters leaving nothing, offers the search alone', () => {
    render(
      <GalleryScreen
        gallery={{ ...GALLERY, films: [], total: 0 }}
        search={{ q: 'horas', genero: 'Comedy' }}
      />,
    )
    expect(screen.getByText('Nada com “horas” e esses filtros')).toBeTruthy()
    expect(
      screen
        .getByRole('link', { name: 'Buscar sem os filtros' })
        .getAttribute('href'),
    ).toBe('/explorar?q=horas')
  })
})

describe('Explorar (#1478), second part', () => {
  it('opens a quick chip’s menu of links and the order beside the count', async () => {
    const onSearch = vi.fn<(next: GallerySearch, replace?: boolean) => void>()
    render(<GalleryScreen gallery={GALLERY} search={{}} onSearch={onSearch} />)
    const genres = screen.getByRole('list', { name: 'Gênero' })
    const comedy = within(genres).getByRole('link', { name: 'Comédia' })
    expect(comedy.getAttribute('href')).toBe('/explorar?genero=Comedy')
    await userEvent.click(comedy)
    expect(onSearch).toHaveBeenLastCalledWith({ genero: 'Comedy' })
    expect(
      screen.getByText('Mais votados', { selector: 'summary span' }),
    ).toBeTruthy()
    expect(
      within(screen.getByRole('list', { name: 'Ordem', hidden: true }))
        .getByRole('link', { name: 'Mais novos', hidden: true })
        .getAttribute('href'),
    ).toBe('/explorar?ordem=ano')
    expect(
      screen.getByRole('link', { name: 'Dar notas' }).getAttribute('href'),
    ).toBe('/galeria/avaliar')
  })
})

it('says Não vi once, in the Já vi toggle, with no chip of it, and Dar notas beside the count (#1594)', () => {
  render(
    <GalleryScreen
      gallery={GALLERY}
      search={{ visto: 'nao' }}
      onSearch={vi.fn<(next: GallerySearch) => void>()}
    />,
  )
  expect(screen.queryByRole('button', { name: 'Tirar Não vi' })).toBeNull()
  const count = screen.getByText('1.234')
  const rate = screen.getByRole('link', { name: 'Dar notas' })
  const sort = screen.getByLabelText('Ordenar: Mais votados')
  expect(
    count.compareDocumentPosition(rate) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy()
  expect(
    rate.compareDocumentPosition(sort) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy()
})

it('opens Gênero and Década on Tanto faz, the group off, as Já vi (#1556)', async () => {
  const onSearch = vi.fn<(next: GallerySearch, replace?: boolean) => void>()
  render(
    <GalleryScreen
      gallery={GALLERY}
      search={{ genero: 'Drama', decada: '1990' }}
      onSearch={onSearch}
    />,
  )
  expect(screen.getByText('Gênero: Drama')).toBeTruthy()
  expect(screen.getByText('Década: anos 90')).toBeTruthy()
  const decades = screen.getByRole('list', { name: 'Década' })
  const [any] = within(decades).getAllByRole('link')
  expect(any?.textContent).toBe('Tanto faz')
  expect(any?.getAttribute('aria-current')).toBeNull()
  await userEvent.click(any as HTMLElement)
  expect(onSearch).toHaveBeenLastCalledWith({ genero: 'Drama' })
})

it('says the Galeria cannot open when the engine cannot run', () => {
  render(<GalleryScreen gallery={null} search={{}} />)

  expect(screen.getByText('Não deu para abrir a Galeria agora.')).toBeTruthy()
  expect(screen.queryByRole('list', { name: 'Filmes' })).toBeNull()
})

it.each([
  [
    'prevista',
    'Ordem pela nota segura: a prevista, descontada a dúvida. Sem os que já têm Nota; os sem Nota prevista vêm no fim.',
  ],
  [
    'nota',
    'Da maior para a menor nota do IMDb, só filmes com 25 mil votos ou mais',
  ],
] as const)(
  'keeps the %s explanation after the controls (#1699)',
  (ordem, caption) => {
    render(<GalleryScreen gallery={GALLERY} search={{ ordem }} />)
    expect(screen.getByText('1.234')).toBeTruthy()
    const rate = screen.getByRole('link', { name: 'Dar notas' })
    expect(
      rate.compareDocumentPosition(screen.getByText(caption)) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
  },
)
