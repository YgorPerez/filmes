// @vitest-environment happy-dom
// The resolution queue as the Dono works it: what each card says, and what
// each form posts (`parseQueue`, the same reader the route uses).
import { queueActionInput } from '#/content/imports-input'
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react'
import { renderToString } from 'react-dom/server'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import {
  parseQueue,
  QUEUE_NOTICES,
  QUEUE_REFUSALS,
} from '#/content/import-action'
import type { QueuePage } from '#/platform/imports'
import { QUEUE } from './import-status'
import { RATINGS } from './rating-draft'
import { QueueScreen } from './queue'

afterEach(() => {
  cleanup()
  document.body.innerHTML = ''
})

const QUEUE_PAGE: QueuePage = {
  items: [
    {
      id: 'filme-perdido-2001-91d7fc73cdee',
      name: 'Filme Perdido',
      year: 2001,
      reason: 'nem o Wikidata nem o TMDB acharam o filme',
      people: ['quim', 'olga'],
      ratings: [],
      candidates: [],
    },
    {
      id: 'vento-norte-2020-e2bf439e1af6',
      name: 'Vento Norte',
      year: 2020,
      reason: 'o TMDB achou mais de um filme com esse título',
      people: ['quim'],
      ratings: [{ person: 'quim', rating: 7, source: 'Letterboxd' }],
      candidates: [
        {
          tmdb: '9102',
          title: 'Vento Norte',
          originalTitle: null,
          year: 2020,
          link: 'https://www.themoviedb.org/movie/9102',
          poster: 'https://image.tmdb.org/t/p/w185/v.jpg',
          overview: 'Um faroleiro e a filha esperam o vento.',
          directors: ['Helena Prado'],
          runtime: 104,
          countries: ['BR'],
          language: null,
        },
        {
          tmdb: '9103',
          title: 'Vento Norte',
          originalTitle: 'Nordwind',
          year: 2020,
          link: 'https://www.themoviedb.org/movie/9103',
          poster: null,
          overview: null,
          directors: ['Jonas Weber'],
          runtime: 88,
          countries: ['DE', 'DK'],
          language: 'de',
        },
      ],
    },
  ],
  names: { quim: 'Quim' },
  attributions: [
    {
      source: 'TMDB',
      text: 'This product uses the TMDB API but is not endorsed or certified by TMDB.',
    },
  ],
}

const card = (title: string) => screen.getByRole('region', { name: title })

/** The form's action as the server reads it, sent by `submitter`. */
const posted = (form: HTMLElement, submitter?: HTMLElement) => {
  expect(form).toBeInstanceOf(HTMLFormElement)
  const element = form as HTMLFormElement
  expect(element.method).toBe('post')
  expect(new URL(element.action).pathname).toBe('/fila/acao')
  const data = new FormData(element)
  if (submitter instanceof HTMLButtonElement && submitter.name)
    data.set(submitter.name, submitter.value)
  return parseQueue(queueActionInput.read(data))
}

describe('QueueScreen', () => {
  it('shows each film, why it waits and whose taste it counts in', () => {
    render(<QueueScreen queue={QUEUE_PAGE} />)
    const lost = card('Filme Perdido (2001)')
    expect(lost.textContent).toContain(
      'nem o Wikidata nem o TMDB acharam o filme',
    )
    // A Pessoa the list does not name shows by her slug.
    expect(lost.textContent).toContain(
      'Conta no gosto de Quim e olga quando você resolver.',
    )
    expect(within(lost).queryByText(QUEUE.candidates)).toBeNull()
    const wind = card('Vento Norte (2020)')
    // The Nota her file gave it (#932).
    expect(within(wind).getByText('Quim deu 7 · do Letterboxd')).toBeTruthy()
    expect(within(wind).getByText(QUEUE.candidates)).toBeTruthy()
    expect(within(wind).getByText('Nordwind')).toBeTruthy()
    // The twins told apart: a poster and a synopsis.
    expect(
      within(wind).getByRole('img', {
        name: QUEUE.poster('Vento Norte (2020)'),
      }),
    ).toBeTruthy()
    expect(
      within(wind).getByText('Um faroleiro e a filha esperam o vento.'),
    ).toBeTruthy()
    expect(
      within(wind)
        .getAllByRole('link', { name: 'Vento Norte (2020)' })
        .map((a) => a.getAttribute('href')),
    ).toEqual([
      'https://www.themoviedb.org/movie/9102',
      'https://www.themoviedb.org/movie/9103',
    ])
    expect(screen.getByText(QUEUE.attribution)).toBeTruthy()
    // The twins told apart by director, runtime and country; the German
    // synopsis is not shown (#274).
    // A runtime never wraps inside its value (#923).
    expect(wind.textContent).toContain(
      `Direção: Helena Prado · ${RATINGS.runtime(104)} · Brasil`,
    )
    expect(wind.textContent).toContain(QUEUE.noOverview)
  })
})

describe('QueueScreen search and confirmation', () => {
  it('opens the search on a film with no suggestion, asking which film (#1292)', () => {
    render(<QueueScreen queue={QUEUE_PAGE} />)
    const fold = (title: string) =>
      card(title).querySelector('details') as HTMLDetailsElement
    expect(fold('Filme Perdido (2001)').open).toBe(true)
    expect(
      within(card('Filme Perdido (2001)')).getByText(QUEUE.which),
    ).toBeTruthy()
    expect(fold('Vento Norte (2020)').open).toBe(false)
    expect(
      within(card('Vento Norte (2020)')).getByText(QUEUE.search),
    ).toBeTruthy()
  })

  it('says “seu gosto” to the logged-in Pessoa and names the others (#932)', () => {
    render(<QueueScreen queue={QUEUE_PAGE} viewer="quim" />)
    expect(card('Filme Perdido (2001)').textContent).toContain(
      'Conta no seu gosto e no de olga quando você resolver.',
    )
    expect(card('Vento Norte (2020)').textContent).toContain(
      'Conta no seu gosto quando você resolver.',
    )
  })

  it('explains the two ways out of the queue (#932)', () => {
    render(<QueueScreen queue={QUEUE_PAGE} />)
    const lost = card('Filme Perdido (2001)')
    expect(lost.textContent).toContain(QUEUE.discardLead)
    const notFilm = within(lost).getByRole('button', {
      name: QUEUE.reasonLabel('Não é filme', 'Filme Perdido (2001)'),
    })
    expect(notFilm.getAttribute('aria-describedby')).toBeTruthy()
    expect(
      document.getElementById(notFilm.getAttribute('aria-describedby') ?? '')
        ?.textContent,
    ).toBe(QUEUE.reasons[0].hint)
  })

  it('confirms a film with one of TMDB’s suggestions', () => {
    render(<QueueScreen queue={QUEUE_PAGE} />)
    const button = within(card('Vento Norte (2020)')).getByRole('button', {
      name: QUEUE.pickLabel(
        'Vento Norte (2020)',
        `Direção: Jonas Weber · ${RATINGS.runtime(88)} · Alemanha, Dinamarca · em alemão`,
      ),
    })
    // One velvet button: the first suggestion of the first card (#274).
    expect(button.className).not.toContain('bg-brand')
    expect(posted(button.closest('form') as HTMLElement)).toEqual({
      kind: 'confirm',
      id: 'vento-norte-2020-e2bf439e1af6',
      film: 'https://www.themoviedb.org/movie/9103',
    })
  })
})

describe('QueueScreen, from another Pessoa’s import', () => {
  it('goes back to that import, and every form carries it (#274)', () => {
    render(<QueueScreen queue={QUEUE_PAGE} from="quim" />)
    expect(
      screen
        .getByRole('link', { name: QUEUE.backFrom('Quim') })
        .getAttribute('href'),
    ).toBe('/pessoas/quim/importar')
    const forms = [...document.querySelectorAll<HTMLFormElement>('form')]
    expect(forms.length).toBeGreaterThan(0)
    for (const form of forms) expect(new FormData(form).get('de')).toBe('quim')
  })

  it('goes back to her own import when the Pessoa is not in the queue', () => {
    render(<QueueScreen queue={QUEUE_PAGE} from="ninguem" />)
    expect(
      screen.getByRole('link', { name: QUEUE.back }).getAttribute('href'),
    ).toBe('/meu-gosto/importar')
    expect(document.querySelector('input[name=de]')).toBeNull()
  })

  it('puts the title on a tape with no poster, never a bare “?”', () => {
    render(<QueueScreen queue={QUEUE_PAGE} />)
    const lost = card('Filme Perdido (2001)')
    const tape = lost.querySelector('[aria-hidden=true]')
    expect(tape?.textContent).toBe('Filme Perdido (2001)')
    expect(
      within(lost).getAllByText('Filme Perdido (2001)').length,
    ).toBeGreaterThan(1)
  })
})

describe('QueueScreen, confirming by hand and taking out', () => {
  it('confirms a film by the tconst or link the Dono types', async () => {
    render(<QueueScreen queue={QUEUE_PAGE} />)
    const user = userEvent.setup()
    const form = within(card('Filme Perdido (2001)')).getByRole('form', {
      name: 'Confirmar Filme Perdido (2001)',
    })
    await user.type(
      within(form).getByLabelText(QUEUE.film, { exact: false }),
      'https://www.imdb.com/title/tt9000303/',
    )
    expect(posted(form)).toEqual({
      kind: 'confirm',
      id: 'filme-perdido-2001-91d7fc73cdee',
      film: 'https://www.imdb.com/title/tt9000303/',
    })
  })

  it('takes a film out with one of the reasons, one button each', () => {
    render(<QueueScreen queue={QUEUE_PAGE} />)
    const lost = card('Filme Perdido (2001)')
    const form = within(lost).getByRole('form', {
      name: `${QUEUE.discard}: Filme Perdido (2001)`,
    })
    const [notFilm, ignore] = QUEUE.reasons
    expect(
      posted(
        form,
        within(form).getByRole('button', {
          name: QUEUE.reasonLabel(notFilm.label, 'Filme Perdido (2001)'),
        }),
      ),
    ).toEqual({
      kind: 'discard',
      id: 'filme-perdido-2001-91d7fc73cdee',
      reason: 'não é filme',
    })
    expect(
      posted(
        form,
        within(form).getByRole('button', {
          name: QUEUE.reasonLabel(ignore.label, 'Filme Perdido (2001)'),
        }),
      ),
    ).toEqual({
      kind: 'discard',
      id: 'filme-perdido-2001-91d7fc73cdee',
      reason: 'ignorar',
    })
  })
})

describe('QueueScreen, the Catálogo search', () => {
  it('finds another title in the Catálogo and confirms it with one tap', () => {
    render(
      <QueueScreen
        queue={QUEUE_PAGE}
        search={{
          item: 'filme-perdido-2001-91d7fc73cdee',
          answer: {
            query: 'perdido',
            found: {
              query: 'perdido',
              films: [
                {
                  id: 'tt9000303',
                  title: 'O Filme Perdido',
                  year: 2001,
                  votes: 3000,
                  rating: 7.1,
                  directors: ['Ana Reis'],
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
          },
        }}
      />,
    )
    const lost = card('Filme Perdido (2001)')
    // A `<search>` landmark: jsdom does not give the element its role yet.
    const search = lost.querySelector<HTMLElement>('search')!
    expect(search.getAttribute('aria-label')).toBe(
      QUEUE.searchLabel('Filme Perdido (2001)'),
    )
    // The Catálogo combobox (#924): the film picked has its "É este".
    fireEvent.click(
      within(search).getByRole('option', { name: /^O Filme Perdido/ }),
    )
    const button = within(lost).getByRole('button', {
      name: QUEUE.pickLabel('O Filme Perdido (2001)', 'Ana Reis'),
    })
    expect(posted(button.closest('form') as HTMLElement)).toEqual({
      kind: 'confirm',
      id: 'filme-perdido-2001-91d7fc73cdee',
      film: 'tt9000303',
    })
  })
})

describe('QueueScreen, decisions and notices', () => {
  it('names the film decided and takes the decision back', () => {
    render(
      <QueueScreen
        queue={QUEUE_PAGE}
        done={{
          notice: 'confirmado',
          item: 'vento-norte-2020-e2bf439e1af6',
          title: 'Vento Norte (2020)',
        }}
      />,
    )
    expect(screen.getByRole('status').textContent).toBe(
      QUEUE.notices.confirmado('Vento Norte (2020)'),
    )
    const undo = screen.getByRole('button', {
      name: QUEUE.undoLabel('Vento Norte (2020)'),
    })
    expect(posted(undo.closest('form') as HTMLElement)).toEqual({
      kind: 'reopen',
      id: 'vento-norte-2020-e2bf439e1af6',
    })
  })

  it('asks TMDB again for the whole queue', () => {
    render(<QueueScreen queue={QUEUE_PAGE} />)
    expect(posted(screen.getByRole('form', { name: QUEUE.reprocess }))).toEqual(
      { kind: 'reprocess' },
    )
  })

  it.each(QUEUE_NOTICES)('says what happened: %s', (notice) => {
    render(
      <QueueScreen
        queue={QUEUE_PAGE}
        done={{ notice, resolved: 2, left: 1 }}
      />,
    )
    expect(screen.getByRole('status').textContent).toContain(
      QUEUE.notices[notice](undefined, 2, 1),
    )
  })
})

describe('QueueScreen, reprocessing and refusals', () => {
  it('counts what reprocessing did', () => {
    expect(QUEUE.notices.reprocessado(undefined, 1, 0)).toBe(
      'Procurei de novo: 1 filme saiu da fila, 0 continuam.',
    )
    expect(QUEUE.notices.reprocessado()).toBe(
      'Procurei de novo: 0 filmes saíram da fila, 0 continuam.',
    )
  })

  it.each(QUEUE_REFUSALS)('says why not: %s', (refusal) => {
    render(<QueueScreen queue={QUEUE_PAGE} refusal={refusal} />)
    expect(screen.getByRole('alert').textContent).toContain(
      QUEUE.refusals[refusal],
    )
  })
})

describe('QueueScreen, search results', () => {
  const LOST = 'filme-perdido-2001-91d7fc73cdee'
  const answer = (films: unknown[]) =>
    ({
      query: 'perdido',
      found: {
        query: 'perdido',
        films,
        people: [],
        genres: [],
        shows: [],
        series: [],
      },
    }) as never
  const page = (search: unknown) => {
    cleanup()
    document.body.innerHTML = renderToString(
      <QueueScreen
        queue={QUEUE_PAGE}
        search={{ item: LOST, answer: search } as never}
      />,
    )
    return document.body
  }

  it('lists the films found, each with its É este', () => {
    const body = page(
      answer([
        {
          id: 'tt9000303',
          title: 'O Filme Perdido',
          year: 2001,
          votes: 3000,
          rating: 7.1,
          directors: [],
          brTitle: null,
          originalTitle: null,
          exact: false,
        },
      ]),
    )
    expect(body.textContent).toContain(QUEUE.found('perdido'))
    const pick = within(body).getByRole('button', {
      name: QUEUE.pickLabel('O Filme Perdido (2001)', null),
    })
    expect(pick.hasAttribute('disabled')).toBe(false)
    // The GET form searches again with what was asked.
    const field = body.querySelector<HTMLInputElement>('input[name="buscar"]')
    expect(field?.defaultValue).toBe('perdido')
  })

  it('says when the search found nothing, or could not run', () => {
    expect(page(answer([])).textContent).toContain(QUEUE.none)
    expect(
      page({ query: 'perdido', refused: 'indisponivel' }).textContent,
    ).toContain(QUEUE.refusals.indisponivel)
  })
})

describe('QueueScreen, each Pessoa’s Nota', () => {
  it('names whose Nota each is when the film counts for several', () => {
    const item = {
      ...QUEUE_PAGE.items[0]!,
      ratings: [
        { person: 'quim', rating: 7, source: 'Letterboxd' },
        { person: 'olga', rating: 9, source: 'Trakt' },
        { person: 'rui', rating: 4, source: 'Trakt' },
      ],
      people: ['quim', 'olga', 'rui'],
    }
    render(
      <QueueScreen
        queue={{ ...QUEUE_PAGE, items: [item], names: { quim: 'Quim' } }}
        viewer="olga"
      />,
    )
    const lost = card('Filme Perdido (2001)')
    expect(lost.textContent).toContain(QUEUE.rating(7, 'Letterboxd', 'Quim'))
    expect(lost.textContent).toContain(QUEUE.rating(9, 'Trakt', QUEUE.you))
    expect(lost.textContent).toContain(QUEUE.rating(4, 'Trakt', 'rui'))
  })

  it('says a CSV’s Nota came from the planilha, its file apart (#1421)', () => {
    const item = {
      ...QUEUE_PAGE.items[0]!,
      ratings: [
        { person: 'quim', rating: 6, source: 'CSV filmes-capture-01.csv' },
      ],
      people: ['quim'],
    }
    render(
      <QueueScreen queue={{ ...QUEUE_PAGE, items: [item] }} viewer="quim" />,
    )
    const lost = within(card('Filme Perdido (2001)'))
    expect(lost.getByText('Você deu 6 · da planilha')).toBeTruthy()
    expect(lost.getByText('filmes-capture-01.csv')).toBeTruthy()
  })
})
