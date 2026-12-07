// @vitest-environment happy-dom
// The rating screen (#144): the film picked in the search on its card, a
// Nota on the shared 1–10 scale (#923), a draft kept in the browser until
// Pronto posts it. The Fila de Notas is the Galeria's rating mode now
// (#571): the screen links to it where the Fila's card was. The search
// rates in place, with no reload (#923).
import type { FilmCard, RatingQueue } from '@filmes/engine'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import type { SearchAnswer } from '#/platform/catalog-search'
import { RATING_SCALE } from './rating-scale.copy'
import { RatingScreen } from './ratings'
import { RATINGS } from './ratings.copy'

const searched = vi.hoisted(() => ({
  answer: null as SearchAnswer | null,
}))

vi.mock('./kit/film-search', () => ({
  searchFilms: () => Promise.resolve(searched.answer),
}))

const KEY = 'filmes-notas:teo'

const film = (id: string, title: string, year: number) => ({
  id,
  title,
  originalTitle: null,
  year,
  genres: [],
  directors: [],
  runtime: null,
})

const QUEUE: RatingQueue = {
  person: 'teo',
  rated: 2,
  needed: 20,
  films: [
    {
      ...film('tt9000601', 'Pequenos Milagres', 2019),
      genres: ['Comédia'],
      directors: ['Lia Couto'],
      runtime: 96,
    },
    film('tt9000602', 'Casa Cheia', 2021),
    film('tt9000701', 'Deserto Branco', 2015),
  ],
}

const SEARCH: SearchAnswer = {
  query: 'fronteira',
  found: {
    query: 'fronteira',
    films: [
      {
        id: 'tt9000401',
        title: 'Fronteira',
        year: 2008,
        votes: 40000,
        rating: 7.2,
        directors: ['Rui Tavares'],
        brTitle: null,
        originalTitle: null,
        exact: false,
      },
    ],
    people: [],
    genres: [],
    shows: [],
    series: [],
  },
}

/** A film opened on its card, as the route loads it. */
const picked = (
  id: string,
  title: string,
  year: number | null,
  more: Partial<FilmCard> = {},
): FilmCard => ({
  id,
  title,
  originalTitle: null,
  kind: 'film',
  year,
  endYear: null,
  seasons: null,
  runtime: null,
  directors: [],
  poster: null,
  synopsis: null,
  attributions: [],
  ...more,
})

const MILAGRES = picked('tt9000601', 'Pequenos Milagres', 2019, {
  directors: ['Lia Couto'],
  runtime: 96,
})

/** The screen with `card` picked. */
const Picked = ({
  card = MILAGRES,
  ...props
}: Partial<Parameters<typeof RatingScreen>[0]> & { card?: FilmCard }) => (
  <RatingScreen
    queue={QUEUE}
    search={null}
    film={card.id}
    picked={card}
    {...props}
  />
)

beforeEach(() => {
  localStorage.clear()
  searched.answer = null
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const card = () => within(screen.getByRole('article'))
const sent = () =>
  Object.fromEntries(
    [
      ...document.querySelectorAll<HTMLInputElement>(
        'form[action="/notas/enviar"] input[type="hidden"]',
      ),
    ].map((input) => [input.name, input.value]),
  )

describe('the rating screen', () => {
  it('links to the rating mode where the card of the Fila was (#571)', () => {
    render(<RatingScreen queue={QUEUE} search={null} />)
    expect(screen.queryByRole('article')).toBeNull()
    expect(
      screen
        .getByRole('link', { name: RATINGS.ratingMode.link })
        .getAttribute('href'),
    ).toBe('/galeria/avaliar')
  })

  it('shows the film picked with its directors, year and runtime', () => {
    render(<Picked />)
    expect(card().getByRole('heading').textContent).toBe('Pequenos Milagres')
    // The runtime keeps its no-break spaces (#923); the query folds them.
    expect(
      card().getByText('Direção: Lia Couto · 2019 · 1 h 36').textContent,
    ).toContain(RATINGS.runtime(96))
    // The shared scale, labelled, and no "Não vi" (#923).
    const scale = card().getByRole('group', { name: RATING_SCALE.label })
    expect(
      within(scale)
        .getAllByRole('button')
        .map((b) => b.getAttribute('aria-label')),
    ).toEqual(Array.from({ length: 10 }, (_, i) => RATING_SCALE.option(i + 1)))
    expect(card().queryByRole('button', { name: /Não vi/ })).toBeNull()
  })

  it('takes a digit key as the Nota, 0 for 10, while the card has the focus', async () => {
    const user = userEvent.setup()
    const { rerender } = render(<Picked />)
    card().getByRole('button', { name: 'Nota 1' }).focus()
    await user.keyboard('8')
    expect(screen.queryByRole('article')).toBeNull()
    rerender(<Picked card={picked('tt9000602', 'Casa Cheia', 2021)} />)
    card().getByRole('button', { name: 'Nota 1' }).focus()
    await user.keyboard('0')
    expect(sent()).toMatchObject({
      'nota.tt9000601': '8',
      'nota.tt9000602': '10',
    })
  })

  it('a Nota goes to the draft and the card gives way; Pronto posts the draft', async () => {
    const user = userEvent.setup()
    render(<Picked />)

    await user.click(card().getByRole('button', { name: 'Nota 8' }))

    expect(screen.queryByRole('article')).toBeNull()
    expect(
      screen.getByRole('link', { name: RATINGS.ratingMode.link }),
    ).toBeTruthy()
    expect(
      screen.getAllByText('Pequenos Milagres').at(-1)?.closest('li')
        ?.textContent,
    ).toContain('8')
    expect(sent()).toEqual({ 'nota.tt9000601': '8' })
    // With a Nota to send, Pronto turns into the screen's orange (#274).
    expect(
      screen.getByRole('button', { name: RATINGS.doneLabel(1) }).className,
    ).toContain('bg-sticker-orange')
    // What the tap did: said aloud and counted toward ten.
    expect(
      screen.getByText(RATINGS.announceRated(8, 'Pequenos Milagres')),
    ).toBeTruthy()
    expect(screen.getByText(RATINGS.progress(3, 20))).toBeTruthy()
  })
})

describe('the rating screen', () => {
  it('"Voltar ao anterior" brings the film back', async () => {
    const user = userEvent.setup()
    render(<Picked />)
    await user.click(card().getByRole('button', { name: 'Nota 8' }))
    await user.click(
      screen.getByRole('button', {
        name: RATINGS.undoLabel('Pequenos Milagres'),
      }),
    )
    expect(card().getByRole('heading').textContent).toBe('Pequenos Milagres')
    expect(sent()).toEqual({})
  })

  it('at the goal, says it once, then the way to the rating mode', async () => {
    const user = userEvent.setup()
    const { rerender } = render(<Picked queue={{ ...QUEUE, rated: 19 }} />)
    await user.click(card().getByRole('button', { name: 'Nota 8' }))

    expect(screen.queryByRole('article')).toBeNull()
    expect(screen.getByText(RATINGS.goal(20))).toBeTruthy()
    await user.click(screen.getByRole('button', { name: RATINGS.more }))
    expect(
      screen.getByRole('link', { name: RATINGS.ratingMode.link }),
    ).toBeTruthy()
    // One goal (#274), the régua's (#923): past it, the bar only counts.
    expect(screen.getByText('20 Notas')).toBeTruthy()
    rerender(
      <Picked
        queue={{ ...QUEUE, rated: 19 }}
        card={picked('tt9000602', 'Casa Cheia', 2021)}
      />,
    )
    await user.click(card().getByRole('button', { name: 'Nota 7' }))
    expect(screen.getByText('21 Notas')).toBeTruthy()
  })
})

describe('the rating screen', () => {
  it('shows the card the route loads: poster, Portuguese title, synopsis', async () => {
    render(
      <RatingScreen
        queue={QUEUE}
        search={SEARCH}
        film="tt9000401"
        loadCard={(id) =>
          Promise.resolve({
            ...picked(id, 'A Fronteira', 2008),
            originalTitle: 'Fronteira',
            poster: 'https://image.tmdb.org/t/p/w185/p.jpg',
            synopsis: 'Dois irmãos atravessam a serra.',
          })
        }
      />,
    )
    expect((await card().findByRole('heading')).textContent).toBe('A Fronteira')
    expect(await card().findByText('Fronteira')).toBeTruthy()
    expect(card().getByText('Dois irmãos atravessam a serra.')).toBeTruthy()
    expect(
      card().getByRole('img', { name: RATINGS.poster('A Fronteira') }),
    ).toBeTruthy()
  })

  it('Pronto with no Nota says it needs one', async () => {
    const fetched = vi.fn<typeof fetch>()
    vi.stubGlobal('fetch', fetched)
    const user = userEvent.setup()
    render(<Picked />)
    await user.click(card().getByRole('button', { name: 'Nota 8' }))
    await user.click(
      screen.getByRole('button', { name: RATINGS.remove('Pequenos Milagres') }),
    )

    expect(sent()).toEqual({})
    // Nothing to send: Pronto is no orange button yet (#274).
    const pronto = screen.getByRole('button', { name: RATINGS.doneLabel(0) })
    expect(pronto.className).not.toContain('bg-sticker-orange')
    await user.click(pronto)
    expect(screen.getByText(RATINGS.nothing)).toBeTruthy()
    expect(fetched).not.toHaveBeenCalled()
  })

  it('a Nota taken back leaves the draft', async () => {
    const user = userEvent.setup()
    render(<Picked />)
    await user.click(card().getByRole('button', { name: 'Nota 8' }))

    await user.click(
      screen.getByRole('button', { name: RATINGS.remove('Pequenos Milagres') }),
    )

    expect(sent()).toEqual({})
  })
})

describe('the rating screen', () => {
  it('keeps the draft through a reload', async () => {
    const user = userEvent.setup()
    const first = render(<Picked />)
    await user.click(card().getByRole('button', { name: 'Nota 8' }))
    first.unmount()

    render(<Picked />)

    expect(screen.queryByRole('article')).toBeNull()
    expect(sent()).toEqual({ 'nota.tt9000601': '8' })
  })

  it('once Pronto wrote them, the sent Notas leave the draft and it says how many', async () => {
    // The post goes on its way and the page reloads before it answers.
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>(() => new Promise<Response>(() => {})),
    )
    const user = userEvent.setup()
    const first = render(<Picked />)
    await user.click(card().getByRole('button', { name: 'Nota 8' }))
    await user.click(screen.getByRole('button', { name: RATINGS.doneLabel(1) }))
    first.unmount()

    render(<RatingScreen queue={QUEUE} search={null} written={1} />)

    expect(screen.getByText(RATINGS.written(1)).getAttribute('role')).toBe(
      'status',
    )
    expect(screen.getByRole('link', { name: RATINGS.ask })).toBeTruthy()
    expect(sent()).toEqual({})
    expect(localStorage.getItem(KEY)).not.toContain('tt9000601"')
  })

  it('a film picked in the search is the one to rate', () => {
    render(<RatingScreen queue={QUEUE} search={SEARCH} film="tt9000401" />)
    expect(card().getByRole('heading').textContent).toBe('Fronteira')
    expect(card().getByText('Direção: Rui Tavares · 2008')).toBeTruthy()
    expect(
      screen.getByRole('button', {
        name: RATINGS.pickLabel('Fronteira (2008)'),
      }),
    ).toBeTruthy()
  })
})

describe('the rating screen', () => {
  it('says when the engine cannot run', () => {
    render(<RatingScreen queue={null} search={null} />)
    expect(screen.getByRole('alert').textContent).toContain(RATINGS.unavailable)
  })
})

describe('the rating card, at its edges', () => {
  it('ignores a digit held with a modifier and keys that are no digit', async () => {
    const user = userEvent.setup()
    render(<Picked />)
    card().getByRole('button', { name: 'Nota 1' }).focus()
    await user.keyboard('{Control>}8{/Control}')
    await user.keyboard('x')
    expect(card().getByRole('heading').textContent).toBe('Pequenos Milagres')
  })

  it('shows a film without a year by its name alone', () => {
    render(<Picked card={picked('tt9000801', 'Sem Data', null)} />)
    expect(card().getByRole('heading').textContent).toBe('Sem Data')
    expect(card().queryByText(/20\d\d/)).toBeNull()
  })

  it('says she can ask for a film once she has the goal', () => {
    render(
      <RatingScreen
        queue={{ ...QUEUE, rated: 22 }}
        search={null}
        written={3}
      />,
    )
    expect(screen.getByText(RATINGS.writtenNext)).toBeTruthy()
  })
})

describe('the rating screen and the Notas she has (#274)', () => {
  it('says her Nota on a search result, without the ID, and its button changes it', () => {
    render(
      <RatingScreen queue={QUEUE} search={SEARCH} rated={{ tt9000401: 10 }} />,
    )
    const results = screen.getByRole('region', { name: 'Buscar no Catálogo' })
    expect(results.textContent).not.toContain('tt9000401')
    expect(results.textContent).toContain(
      `Direção: Rui Tavares · ${RATINGS.yourRating(10)}`,
    )
    expect(
      within(results).getByRole('button', {
        name: RATINGS.changeLabel('Fronteira (2008)'),
      }),
    ).toBeTruthy()
  })

  it('opens a film no search found on its card, with her Nota', () => {
    render(
      <RatingScreen
        queue={QUEUE}
        search={null}
        film="tt9000401"
        rated={{ tt9000401: 10 }}
        picked={{
          id: 'tt9000401',
          title: 'Fronteira',
          originalTitle: null,
          kind: 'film',
          year: 2008,
          endYear: null,
          seasons: null,
          runtime: 101,
          directors: ['Rui Tavares'],
          poster: null,
          synopsis: null,
          attributions: [],
        }}
      />,
    )
    expect(card().getByRole('heading').textContent).toBe('Fronteira')
    expect(card().getByText(RATINGS.ratedNow(10))).toBeTruthy()
  })

  it('keeps three circles in the bar, "+N" the last, and the count on one line', async () => {
    const user = userEvent.setup()
    const { rerender } = render(<RatingScreen queue={QUEUE} search={null} />)
    for (const rating of [3, 4, 5, 6, 7]) {
      rerender(
        <Picked card={picked(`tt90010${rating}`, `Filme ${rating}`, 2000)} />,
      )
      await user.click(card().getByRole('button', { name: `Nota ${rating}` }))
    }
    const bar = screen.getByRole('region', { name: RATINGS.bar })
    // Two discs and "+3": with "7 de 20 Notas" and Pronto, three circles
    // are what fits one line at 390px.
    expect(bar.textContent).toContain('+3')
    // The unit on the bar, toward the goal too (#348).
    expect(bar.textContent).toContain('7 de 20 Notas')
    expect(
      within(bar).getByRole('button', { name: RATINGS.doneLabel(5) })
        .textContent,
    ).toBe('Pronto · 5')
  })
})

describe('the live search of Dar notas (#923)', () => {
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
          directors: ['Rui Tavares'],
          brTitle: null,
          originalTitle: null,
          exact: true,
        },
      ],
    },
  }

  it('finds as she types and rates a film in its row, with no reload', async () => {
    searched.answer = FOUND
    const fetched = vi.fn<typeof fetch>()
    vi.stubGlobal('fetch', fetched)
    const user = userEvent.setup()
    render(<RatingScreen queue={QUEUE} search={null} />)
    const results = screen.getByRole('region', { name: 'Buscar no Catálogo' })

    await user.type(within(results).getByRole('searchbox'), 'casa')
    const open = await within(results).findByRole('button', {
      name: RATINGS.pickLabel('Casa Cheia (2021)'),
    })
    await user.click(open)
    const scale = within(results).getByRole('group', {
      name: RATINGS.scaleOf('Casa Cheia (2021)'),
    })
    await user.click(within(scale).getByRole('button', { name: 'Nota 7' }))

    // The Nota sits in the draft and on the row; the search stays put.
    expect(sent()).toEqual({ 'nota.tt9000602': '7' })
    expect(results.textContent).toContain(RATINGS.pendingRating(7))
    expect(
      (within(results).getByRole('searchbox') as HTMLInputElement).value,
    ).toBe('casa')
    expect(
      within(results).getByRole('button', {
        name: RATINGS.changeLabel('Casa Cheia (2021)'),
      }),
    ).toBeTruthy()
    expect(fetched).not.toHaveBeenCalled()
  })
})
