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

/** The filters form. jsdom has no media query: it always sees the phone's
 * closed sheet (a popover), so the form and its controls count as hidden. */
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
  expect(screen.getByText('1.234 filmes')).toBeTruthy()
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

it('has every filter in a GET form to the Galeria, with what the address says', () => {
  render(
    <GalleryScreen
      gallery={GALLERY}
      search={{ genero: 'Comedy', visto: 'nao', ordem: 'titulo' }}
    />,
  )
  const form = filters()

  expect(form.getAttribute('action')).toBe('/galeria')
  expect(form.getAttribute('method')).toBe('get')
  expect(within(form).getByLabelText('Gênero')).toHaveProperty(
    'value',
    'Comedy',
  )
  expect(within(form).getByLabelText('Ordem')).toHaveProperty('value', 'titulo')
  expect(
    within(form).getByRole('radio', { name: 'Não vi', hidden: true }),
  ).toHaveProperty('checked', true)
  for (const label of [
    'Década',
    'País',
    'Idioma original',
    'Nota mínima no IMDb',
    'Votos no IMDb',
  ])
    expect(within(form).getByLabelText(label)).toBeTruthy()
  expect(
    within(form).getByRole('checkbox', {
      name: 'Na minha lista',
      hidden: true,
    }),
  ).toBeTruthy()
  // How many filters are on, on the button that opens them on a phone.
  expect(screen.getByRole('button', { name: 'Filtros · 2' }).textContent).toBe(
    'Filtros · 2',
  )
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

it('with the JavaScript, applies the filters at once', async () => {
  const onSearch = vi.fn<(next: GallerySearch) => void>()
  render(<GalleryScreen gallery={GALLERY} search={{}} onSearch={onSearch} />)
  const form = filters()

  await userEvent.selectOptions(within(form).getByLabelText('Gênero'), 'Drama')
  expect(onSearch).toHaveBeenLastCalledWith({ genero: 'Drama' })
  await userEvent.click(
    within(form).getByRole('radio', { name: 'Não vi', hidden: true }),
  )
  expect(onSearch).toHaveBeenLastCalledWith({
    genero: 'Drama',
    visto: 'nao',
  })
})

it('without the JavaScript, applies the filters by “Aplicar filtros” only', () => {
  render(<GalleryScreen gallery={GALLERY} search={{}} />)
  expect(
    within(filters()).getByRole('button', {
      name: 'Aplicar filtros',
      hidden: true,
    }),
  ).toBeTruthy()
  cleanup()

  // With it, a change applies at once and the button says nothing more.
  render(
    <GalleryScreen
      gallery={GALLERY}
      search={{}}
      onSearch={vi.fn<(next: GallerySearch) => void>()}
    />,
  )
  expect(
    within(filters()).queryByRole('button', {
      name: 'Aplicar filtros',
      hidden: true,
    }),
  ).toBeNull()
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
      .getByRole('navigation', { name: 'Prateleiras' })
      .querySelector('[aria-current="page"]')?.textContent,
  ).toBe('Os 250 de maior nota')
  expect(new FormData(form as HTMLFormElement).get('maior_nota')).toBe('sim')
})

it('has the Climas as chips, checked by the address, that narrow the Galeria at once', async () => {
  const onSearch = vi.fn<(next: GallerySearch) => void>()
  render(
    <GalleryScreen
      gallery={GALLERY}
      search={{ clima: 'leve' }}
      onSearch={onSearch}
    />,
  )
  const form = filters()
  const chip = (name: string) =>
    within(form).getByRole('checkbox', { name, hidden: true })

  expect(chip('leve')).toHaveProperty('checked', true)
  expect(chip('conhecido')).toHaveProperty('checked', false)
  await userEvent.click(chip('assustador'))
  expect(onSearch).toHaveBeenLastCalledWith({ clima: 'leve,assustador' })
  await userEvent.click(chip('leve'))
  expect(onSearch).toHaveBeenLastCalledWith({ clima: 'assustador' })
})

it('keeps the control the Dono changed, and starts over when the address changes elsewhere', async () => {
  const onSearch = vi.fn<(next: GallerySearch) => void>()
  const { rerender } = render(
    <GalleryScreen gallery={GALLERY} search={{}} onSearch={onSearch} />,
  )
  const genre = () => within(filters()).getByLabelText('Gênero')
  const before = genre()

  await userEvent.selectOptions(before, 'Drama')
  rerender(
    <GalleryScreen
      gallery={GALLERY}
      search={{ genero: 'Drama' }}
      onSearch={onSearch}
    />,
  )
  expect(genre()).toBe(before)

  rerender(<GalleryScreen gallery={GALLERY} search={{}} onSearch={onSearch} />)
  expect(genre()).not.toBe(before)
  expect(genre()).toHaveProperty('value', '')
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
  ).toEqual(['/galeria', '/galeria'])
  expect(screen.getByText('0 filmes')).toBeTruthy()
})

it('has the streaming services as chips, checked by the address (#559)', async () => {
  const onSearch = vi.fn<(next: GallerySearch) => void>()
  render(
    <GalleryScreen
      gallery={GALLERY}
      search={{ servico: '8' }}
      onSearch={onSearch}
    />,
  )
  const chip = (name: string) =>
    within(filters()).getByRole('checkbox', { name, hidden: true })

  expect(chip('Netflix')).toHaveProperty('checked', true)
  await userEvent.click(chip('Disney+'))
  expect(onSearch).toHaveBeenLastCalledWith({ servico: '8,337' })
  expect(
    within(filters()).getByText('Dados de onde assistir: JustWatch.'),
  ).toBeTruthy()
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
    expect(screen.queryByText('1.234 filmes')).toBeNull()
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
    expect(screen.getByText('1.234 filmes')).toBeTruthy()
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
    expect(shows.getAttribute('href')).toBe('/galeria?tipo=serie&genero=Drama')
  })

  it('counts and names the Séries, and the filters keep the kind', async () => {
    const onSearch = vi.fn<(next: GallerySearch, hash?: string) => void>()
    render(
      <GalleryScreen
        gallery={SHOWS}
        search={{ tipo: 'serie' }}
        onSearch={onSearch}
      />,
    )

    expect(screen.getByText('3 séries')).toBeTruthy()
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
    await userEvent.selectOptions(
      within(filters()).getByLabelText('Gênero'),
      'Drama',
    )
    expect(onSearch).toHaveBeenLastCalledWith({
      tipo: 'serie',
      genero: 'Drama',
    })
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
      expect(link.getAttribute('href')).toBe('/galeria?tipo=serie')
  })
})

it('says the Galeria cannot open when the engine cannot run', () => {
  render(<GalleryScreen gallery={null} search={{}} />)

  expect(screen.getByText('A Galeria não abriu agora.')).toBeTruthy()
  expect(screen.queryByRole('list', { name: 'Filmes' })).toBeNull()
})
