// @vitest-environment happy-dom
// The film's sheet of a Session (#1534): a name in it leads to
// `/nome/<QID>`, and Back opens the sheet again on the same film; a click
// for a new tab keeps nothing.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test'
import { peekSheet, takeSheet } from './film-sheet-back'
import { FILM_PAGE_SAMPLE } from './film-page.fixture'
import { FilmSheetHost } from './film-view-sheet'
import { filmViewQuery } from './film-view-query'
import { SessionFilmSheetView } from './session-film-sheet'
import { OWNER_DECK } from './session-votes.fixture'

// The page stays where it is: the router would go to `/nome/<QID>`.
const stay = (event: Event) => event.preventDefault()
beforeEach(() => document.addEventListener('click', stay))

afterEach(() => {
  document.removeEventListener('click', stay)
  cleanup()
  sessionStorage.clear()
})

const sheet = (keep?: () => unknown) =>
  render(
    <SessionFilmSheetView
      id={FILM_PAGE_SAMPLE.id}
      onClose={() => {}}
      presentes={{
        people: OWNER_DECK.people,
        sheet: OWNER_DECK.films[0]!.sheet,
      }}
      section="people"
      keep={keep}
      state={{
        status: 'ready',
        data: { page: FILM_PAGE_SAMPLE, friends: null, providers: null },
      }}
    />,
  )

const name = () =>
  screen.getAllByRole('link', { hidden: true, name: 'Davi Couto' })[0]!

describe('a name in the sheet', () => {
  it('keeps the sheet, with the screen’s own state, for Back', () => {
    sheet(() => ({ card: 3 }))
    fireEvent.click(name())
    expect(takeSheet()).toEqual({
      film: FILM_PAGE_SAMPLE.id,
      section: 'people',
      state: { card: 3 },
    })
    // Taken once: a second Back opens the screen alone.
    expect(takeSheet()).toBeNull()
  })

  it('keeps nothing on a click for a new tab', () => {
    sheet()
    fireEvent.click(name(), { ctrlKey: true })
    expect(peekSheet()).toBeNull()
  })

  it('keeps nothing for another film', () => {
    sheet()
    fireEvent.click(name())
    expect(takeSheet('tt0000001')).toBeNull()
    expect(peekSheet()?.film).toBe(FILM_PAGE_SAMPLE.id)
  })
})

describe('Back from a name in the Galeria', () => {
  it('opens the sheet again on the same film', async () => {
    sheet()
    fireEvent.click(name())
    cleanup()
    const client = new QueryClient({
      defaultOptions: { queries: { staleTime: Infinity, retry: false } },
    })
    client.setQueryData(filmViewQuery(FILM_PAGE_SAMPLE.id).queryKey, {
      page: FILM_PAGE_SAMPLE,
      friends: null,
      providers: null,
    })
    render(
      <QueryClientProvider client={client}>
        <FilmSheetHost>
          <p>Galeria</p>
        </FilmSheetHost>
      </QueryClientProvider>,
    )
    expect(
      await screen.findByRole('heading', {
        hidden: true,
        name: FILM_PAGE_SAMPLE.title,
      }),
    ).toBeTruthy()
    expect(peekSheet()).toBeNull()
  })
})

describe('a Presente’s facts in the sheet', () => {
  it('group by elo, each folding past its first two (#1591)', () => {
    const base = OWNER_DECK.films[0]!.sheet!
    const who = (OWNER_DECK.people.find((p) => p.owner) ??
      OWNER_DECK.people[0])!.slug
    const line = (text: string) => ({
      people: [who],
      strength: 'weak' as const,
      text,
      source: null,
      against: false,
    })
    const cast = (name: string) =>
      line(
        `com ${name} no elenco, como 2 filmes a que deu nota alta: Cais (2010) e Poeira (2019)`,
      )
    render(
      <SessionFilmSheetView
        id={FILM_PAGE_SAMPLE.id}
        onClose={() => {}}
        presentes={{
          people: OWNER_DECK.people,
          sheet: {
            ...base,
            withoutFact: [],
            lines: [
              cast('Ana Brito'),
              line('está na lista do Letterboxd'),
              line(
                'produzido por Caio Reis, como 2 filmes a que deu nota alta: Poeira (2019) e Cais (2010)',
              ),
              cast('Rui Teles'),
              cast('Davi Couto'),
            ],
          },
        }}
        section="people"
        state={{
          status: 'ready',
          data: { page: FILM_PAGE_SAMPLE, friends: null, providers: null },
        }}
      />,
    )
    const listed = (name: string) =>
      screen
        .getByRole('list', { hidden: true, name })
        .querySelectorAll(':scope > li')
    expect(screen.getAllByText('Elenco · 3').length).toBeGreaterThan(0)
    expect(listed('Elenco · 3')).toHaveLength(2)
    expect(listed('Produção · 1')).toHaveLength(1)
    // The third of the elo is folded inside its group, never dropped.
    const more = listed('Mais 1 em elenco')
    expect(more).toHaveLength(1)
    expect(more[0]!.textContent).toContain('Davi Couto')
    expect(more[0]!.closest('details')?.open).toBe(false)
  })
})
