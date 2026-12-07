// @vitest-environment happy-dom
// The Galeria's film sheet (#990): a plain click on a film's link opens the
// film's page in a sheet over the screen, a click for a new tab stays the
// link's; the sheet reads the film (here, from the query's cache) and an
// action's answer that comes back to the film stays in it.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { FILM_PAGE } from './film-page.copy'
import { FILM_PAGE_SAMPLE } from './film-page.fixture'
import {
  FilmSheetHost,
  FilmViewSheet,
  useFilmLinkClick,
} from './film-view-sheet'
import { answerOf, filmViewQuery } from './film-view-query'

afterEach(cleanup)

function Link({ id }: { id: string }) {
  return (
    <a href={`/filme/${id}`} onClick={useFilmLinkClick(id)}>
      Cais 2 (2012)
    </a>
  )
}

/** The host over a cache that already has the film, so nothing is read. */
function renderHost() {
  const client = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, retry: false } },
  })
  client.setQueryData(filmViewQuery(FILM_PAGE_SAMPLE.id).queryKey, {
    page: FILM_PAGE_SAMPLE,
    friends: null,
    providers: null,
  })
  return render(
    <QueryClientProvider client={client}>
      <FilmSheetHost>
        <Link id={FILM_PAGE_SAMPLE.id} />
      </FilmSheetHost>
    </QueryClientProvider>,
  )
}

describe('FilmSheetHost', () => {
  it('opens the film in a sheet on a plain click, and closes it', () => {
    renderHost()
    const link = screen.getByRole('link', { name: 'Cais 2 (2012)' })
    expect(fireEvent.click(link)).toBe(false)
    const sheet = screen.getByRole('dialog', { hidden: true })
    expect(
      within(sheet).getByRole('heading', {
        level: 2,
        name: 'Cais 2',
        hidden: true,
      }),
    ).toBeTruthy()
    fireEvent.click(
      within(sheet).getByRole('button', { name: 'Fechar', hidden: true }),
    )
    expect(screen.queryByRole('dialog', { hidden: true })).toBeNull()
  })

  it('leaves a click for a new tab to the link', () => {
    renderHost()
    const link = screen.getByRole('link', { name: 'Cais 2 (2012)' })
    expect(fireEvent.click(link, { ctrlKey: true })).toBe(true)
    expect(screen.queryByRole('dialog', { hidden: true })).toBeNull()
  })

  it('is a plain link without a host', () => {
    render(<Link id="tt9016502" />)
    const link = screen.getByRole('link', { name: 'Cais 2 (2012)' })
    expect(fireEvent.click(link)).toBe(true)
  })
})

describe('FilmViewSheet', () => {
  it('shows the page’s skeleton while it reads, and links the page', () => {
    render(
      <FilmViewSheet
        id="tt9016502"
        open
        onClose={() => {}}
        state={{ status: 'loading' }}
      />,
    )
    const sheet = screen.getByRole('dialog', { hidden: true })
    expect(sheet.querySelector('[aria-busy="true"]')).toBeTruthy()
    expect(
      within(sheet).getByRole('link', {
        name: FILM_PAGE.openPage,
        hidden: true,
      }),
    ).toHaveProperty('href', expect.stringMatching(/\/filme\/tt9016502$/))
  })

  it('says the Catálogo has no such film', () => {
    render(
      <FilmViewSheet
        id="tt0000000"
        open
        onClose={() => {}}
        state={{
          status: 'ready',
          data: { page: 'unknown', friends: null, providers: null },
        }}
      />,
    )
    expect(
      screen.getByText(FILM_PAGE.unknown.title, { ignore: 'script' }),
    ).toBeTruthy()
  })
})

describe('answerOf', () => {
  it('reads what an action did when it comes back to the film', () => {
    expect(answerOf('/filme/tt9016502?feito=nota', 'tt9016502')).toEqual({
      notice: 'nota',
      refusal: undefined,
      done: undefined,
    })
    expect(answerOf('/serie/tt9050703?erro=item', 'tt9050703')).toMatchObject({
      refusal: 'item',
    })
  })

  it('lets an answer that goes elsewhere go there', () => {
    expect(answerOf('/diario?filme=tt9016502', 'tt9016502')).toBeNull()
    expect(answerOf('/filme/tt9000101?feito=nota', 'tt9016502')).toBeNull()
  })
})
