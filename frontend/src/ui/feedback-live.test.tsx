// @vitest-environment happy-dom
// Contar como foi with the JavaScript in (#235): the form posts by
// `fetch`, a refusal shown on top in place, and "Usar" takes the film
// without leaving the page. The server's side is faked at its edges: the
// Catálogo search (a server function) and `fetch`, answering `{ to }` as
// `answerFetch` does.
import { feedbackActionInput } from '#/content/billboard-input'
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router'
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vite-plus/test'
import { parseFeedback } from '#/content/feedback-form'
import type { FeedbackPage } from '#/platform/feedback'
import { FEEDBACK } from './feedback.copy'
import { RATING_SCALE } from './rating-scale.copy'
import { FeedbackScreen } from './feedback'

vi.mock('./film-search', () => ({
  searchFilms: (query: string) =>
    Promise.resolve({
      query,
      found: {
        query,
        films: [
          {
            id: 'tt0068646',
            title: 'The Godfather',
            brTitle: 'O Poderoso Chefão',
            originalTitle: 'The Godfather',
            year: 1972,
            votes: 2100000,
            rating: null,
            directors: ['Francis Ford Coppola'],
            exact: true,
          },
          {
            id: 'tt9000102',
            title: 'Maré Baixa',
            year: 2015,
            votes: 32000,
            rating: null,
            directors: ['Helena Prado'],
          },
          {
            id: 'tt9000601',
            title: 'Pequenos Milagres',
            year: 2019,
            votes: 41000,
            rating: null,
            directors: ['Rui Campos'],
          },
        ],
        people: [],
        genres: [],
        shows: [],
        series: [],
      },
    }),
}))

const PAGE: FeedbackPage = {
  id: '2026-11-20-iara',
  date: '2026-11-20',
  request: null,
  attendees: [
    { person: 'bruno', name: 'Bruno', owner: true },
    { person: 'iara', name: 'Iara', owner: false },
  ],
  moods: [],
  constraints: [],
  additions: [],
  stars: {},
  earlier: [],
  recommendation: [
    { position: 1, id: 'tt9000101', title: 'O Farol de Areia' },
    { position: 2, id: 'tt9000601', title: 'Pequenos Milagres' },
  ],
  satisfaction: [],
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const form = () =>
  screen.getByRole('form', { name: FEEDBACK.form.label }) as HTMLFormElement

const submit = () => screen.getByRole('button', { name: FEEDBACK.form.submit })

/** The bar's button, then the confirmation it asks for (#936). */
async function send(user: ReturnType<typeof userEvent.setup>) {
  await user.click(submit())
  await user.click(
    screen.getByRole('button', { name: FEEDBACK.form.confirmSubmit }),
  )
}

it('shows the refusal the post came back with on top, keeping the form', async () => {
  const answered = vi.fn<typeof fetch>(() =>
    Promise.resolve(
      Response.json({ to: `/sessoes/${PAGE.id}/contar?erro=comentario` }),
    ),
  )
  vi.stubGlobal('fetch', answered)
  // happy-dom lays nothing out: the alert scrolls into view in a browser.
  const scrolled = vi.fn<() => void>()
  Element.prototype.scrollIntoView = scrolled
  render(<FeedbackScreen session={PAGE.id} page={PAGE} />)
  const user = userEvent.setup()

  await user.click(screen.getByRole('radio', { name: /O Farol de Areia/ }))
  await user.type(screen.getByLabelText('Comentário: Iara'), 'dormiu')
  await send(user)

  expect((await screen.findByRole('alert')).textContent).toBe(
    FEEDBACK.refusals.comentario,
  )
  expect(scrolled).toHaveBeenCalled()
  const [url] = answered.mock.calls[0] ?? []
  expect(url).toBe(form().action)
  expect(
    (screen.getByLabelText('Comentário: Iara') as HTMLInputElement).value,
  ).toBe('dormiu')
  expect(
    (
      screen.getByRole('radio', {
        name: /O Farol de Areia/,
      }) as HTMLInputElement
    ).checked,
  ).toBe(true)
})

it('says it is recording while the post runs, and takes no second post', async () => {
  const answered = vi.fn<typeof fetch>(() => new Promise<Response>(() => {}))
  vi.stubGlobal('fetch', answered)
  render(<FeedbackScreen session={PAGE.id} page={PAGE} />)
  const user = userEvent.setup()

  await user.click(screen.getByRole('radio', { name: /O Farol de Areia/ }))
  await send(user)

  const recording = screen.getByRole('button', {
    name: FEEDBACK.form.submitting,
  }) as HTMLButtonElement
  expect(recording.disabled).toBe(true)
  form().requestSubmit()
  expect(answered).toHaveBeenCalledOnce()
})

it('asks before it records: a tap on the bar alone posts nothing (#936)', async () => {
  const answered = vi.fn<typeof fetch>(() => new Promise<Response>(() => {}))
  vi.stubGlobal('fetch', answered)
  render(<FeedbackScreen session={PAGE.id} page={PAGE} />)
  const user = userEvent.setup()

  await user.click(screen.getByRole('radio', { name: /O Farol de Areia/ }))
  await user.click(submit())
  expect(answered).not.toHaveBeenCalled()
  expect(
    screen.getByRole('heading', { name: FEEDBACK.form.confirm }),
  ).toBeTruthy()
  await user.click(
    screen.getByRole('button', { name: FEEDBACK.form.confirmBack }),
  )
  expect(answered).not.toHaveBeenCalled()

  await send(user)
  expect(answered).toHaveBeenCalledOnce()
})

it('keeps Gravar off, with a line saying why, until a film is marked (#1358)', async () => {
  const answered = vi.fn<typeof fetch>(() => new Promise<Response>(() => {}))
  vi.stubGlobal('fetch', answered)
  render(<FeedbackScreen session={PAGE.id} page={PAGE} />)
  const user = userEvent.setup()

  expect((submit() as HTMLButtonElement).disabled).toBe(true)
  expect(submit().getAttribute('aria-describedby')).toBeTruthy()
  expect(screen.getByText(FEEDBACK.form.pickFirst(false))).toBeTruthy()
  form().requestSubmit()
  expect(answered).not.toHaveBeenCalled()

  await user.click(screen.getByRole('radio', { name: /O Farol de Areia/ }))
  expect((submit() as HTMLButtonElement).disabled).toBe(false)
  expect(screen.queryByText(FEEDBACK.form.pickFirst(false))).toBeNull()
})

it('goes to the Sessão the post closed, through the router', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>(() =>
      Promise.resolve(
        Response.json({ to: `/sessoes/${PAGE.id}?feito=contada` }),
      ),
    ),
  )
  const router = createRouter({
    routeTree: createRootRoute({
      component: () => <FeedbackScreen session={PAGE.id} page={PAGE} />,
    }),
    history: createMemoryHistory({
      initialEntries: [`/sessoes/${PAGE.id}/contar`],
    }),
  })
  render(<RouterProvider router={router} />)
  const user = userEvent.setup()

  await user.click(
    await screen.findByRole('radio', { name: /O Farol de Areia/ }),
  )
  await send(user)

  await waitFor(() =>
    expect(router.state.location.href).toBe(
      `/sessoes/${PAGE.id}?feito=contada`,
    ),
  )
})

it('takes the film “Usar” picks in place, keeping what was filled', async () => {
  render(<FeedbackScreen session={PAGE.id} page={PAGE} />)
  const user = userEvent.setup()

  await user.click(screen.getByRole('radio', { name: FEEDBACK.form.other }))
  await user.click(
    within(
      screen.getByRole('group', {
        name: FEEDBACK.form.ownRatingLabel,
      }),
    ).getByRole('radio', { name: RATING_SCALE.option(8) }),
  )
  await user.type(screen.getByRole('combobox'), 'mare')
  await user.click(
    await screen.findByRole('option', {
      name: /^Maré Baixa/,
    }),
  )

  expect(screen.getByText('Maré Baixa (2015)', { selector: 'p' })).toBeTruthy()
  expect(parseFeedback(feedbackActionInput.read(new FormData(form())))).toEqual(
    {
      ok: {
        film: 'tt9000102',
        reactions: [{ person: 'bruno', kind: 'rating', rating: '4' }],
      },
    },
  )

  // Typing another title lets the film go.
  await user.type(screen.getByRole('combobox'), 'x')
  expect(screen.queryByText('Maré Baixa (2015)', { selector: 'p' })).toBeNull()
})

it('marks the film of the list that “Usar” picks', async () => {
  render(<FeedbackScreen session={PAGE.id} page={PAGE} />)
  const user = userEvent.setup()

  await user.click(screen.getByRole('radio', { name: FEEDBACK.form.other }))
  await user.type(screen.getByRole('combobox'), 'mare')
  await user.click(
    await screen.findByRole('option', {
      name: /^Pequenos Milagres/,
    }),
  )

  expect(
    (
      screen.getByRole('radio', {
        name: /Pequenos Milagres/,
      }) as HTMLInputElement
    ).checked,
  ).toBe(true)
  expect(parseFeedback(feedbackActionInput.read(new FormData(form())))).toEqual(
    {
      ok: { film: 'tt9000601', reactions: [] },
    },
  )
})

it('finds the film by its Brazilian title and takes it by that title', async () => {
  render(<FeedbackScreen session={PAGE.id} page={PAGE} />)
  const user = userEvent.setup()

  await user.click(screen.getByRole('radio', { name: FEEDBACK.form.other }))
  await user.type(screen.getByRole('combobox'), 'poderoso chefao')
  const pick = await screen.findByRole('option', {
    name: /^O Poderoso Chefão/,
  })
  expect(screen.getByText('The Godfather')).toBeTruthy()
  await user.click(pick)

  expect(
    screen.getByText('O Poderoso Chefão (1972)', { selector: 'p' }),
  ).toBeTruthy()
  expect(parseFeedback(feedbackActionInput.read(new FormData(form())))).toEqual(
    {
      ok: { film: 'tt0068646', reactions: [] },
    },
  )
})
