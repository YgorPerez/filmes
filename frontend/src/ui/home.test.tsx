// @vitest-environment happy-dom
// The home after the layout pass (#219, map #218): the counter to ask for
// a film first, the latest Sessão with its Feedback, and the setup guide as
// one list of three steps while a step is pending.
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import type {
  HomeData,
  LatestSession,
  SetupStepView,
} from '#/platform/setup-guide'
import { Home } from './home'
import { HOME } from './setup-steps'
import { MyStartSections } from './my-start'
import { SHOWS } from './show-progress.fixture'

afterEach(cleanup)

const steps = (
  state: Partial<Record<SetupStepView['step'], 'done' | 'skipped'>> = {},
): SetupStepView[] =>
  (['taste', 'import', 'connector'] as const).map((step) => ({
    step,
    done: state[step] === 'done',
    skipped: state[step] === 'skipped',
  }))

const SET_UP: HomeData = {
  person: 'bruno',
  setup: {
    steps: steps({ taste: 'done', import: 'skipped', connector: 'done' }),
    ratings: 12,
    needed: 20,
    fewRatings: true,
  },
  latest: null,
  mcpUrl: 'https://cinema.example/mcp',
  today: '2026-11-22',
  covers: {},
  stale: [],
}

const SESSION: LatestSession = {
  id: '2026-11-21-1',
  date: '2026-11-21',
  request: 'algo leve',
  attendees: [
    { person: 'bruno', name: 'Bruno', owner: true },
    { person: 'teo', name: 'Teo', owner: false },
  ],
  recommendation: [
    { position: 1, id: 'tt1', title: 'O Farol de Areia' },
    { position: 2, id: 'tt2', title: 'Maré Baixa' },
  ],
  open: true,
  chosen: null,
  moods: [],
  constraints: [],
  version: 1,
  toTell: false,
  additions: [],
}

const show = (home: Partial<HomeData> = {}) =>
  render(<Home home={{ ...SET_UP, ...home }} />)

const guiding = (
  state: Parameters<typeof steps>[0] = {},
  ratings = 4,
  fewRatings = true,
): Partial<HomeData> => ({
  setup: { steps: steps(state), ratings, needed: 20, fewRatings },
})

const link = (name: string | RegExp) => screen.getByRole('link', { name })
const href = (name: string | RegExp) => link(name).getAttribute('href')
const guide = () => screen.queryByRole('region', { name: 'Para começar' })

describe('Home', () => {
  it('has no list of screens: the tabs lead to them', () => {
    show()
    expect(screen.queryByRole('navigation')).toBeNull()
    expect(
      screen
        .getAllByRole('link')
        .map((a) => a.getAttribute('href'))
        .every((href) => href === '/sessoes/nova'),
    ).toBe(true)
  })

  it('says where the first Sessão will show, once the guide is out of the way', () => {
    show()
    expect(screen.getByText('Sua primeira Sessão aparece aqui.')).toBeTruthy()
  })

  it('still asks for a film, with no guide, when the engine cannot say', () => {
    show({ setup: null })
    expect(guide()).toBeNull()
    expect(href('Pedir filme')).toBe('/sessoes/nova')
  })
})

const card = () => screen.getByRole('region', { name: 'Última Sessão' })

const STALE = [
  {
    id: SESSION.id,
    date: SESSION.date,
    attendees: ['bruno', 'teo'],
    tonight: null,
  },
]

it('asks first how each stale Sessão went, and not again in its stub (#546)', async () => {
  const { container } = show({ latest: SESSION, stale: STALE })
  await act(() => vi.dynamicImportSettled())
  const asked = screen.getByRole('region', {
    name: 'Sessões para contar',
  })
  expect(within(asked).getByRole('heading').textContent).toBe(
    'Como foi a Sessão de ontem?',
  )
  expect(container.innerHTML.indexOf('Como foi')).toBeLessThan(
    container.innerHTML.indexOf('Pedir filme'),
  )
  expect(card().textContent).not.toContain('Falta contar como foi')
  expect(screen.getAllByRole('link', { name: 'Contar como foi' })).toHaveLength(
    1,
  )
})

it('makes each film a link to its card in the Cartaz, with its cover when there is one', () => {
  show({
    latest: SESSION,
    covers: { tt1: 'https://image.example/tt1.jpg', tt2: null },
  })
  const films = within(card()).getByRole('list', { name: 'Filmes da Sessão' })
  const links = within(films).getAllByRole('link')
  expect(links.map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
    ['1O Farol de Areia', '/sessoes/2026-11-21-1#filme-tt1'],
    ['2Maré Baixa', '/sessoes/2026-11-21-1#filme-tt2'],
  ])
  expect(links[0]?.querySelector('img')?.getAttribute('src')).toBe(
    'https://image.example/tt1.jpg',
  )
  expect(links[1]?.querySelector('img')).toBeNull()
})

it('drops a cover that fails to load, keeping the slot so the numbers line up', () => {
  show({
    latest: SESSION,
    covers: { tt1: 'https://image.example/tt1.jpg', tt2: null },
  })
  const films = within(card()).getByRole('list', { name: 'Filmes da Sessão' })
  const [first, second] = within(films).getAllByRole('link')
  const img = first?.querySelector('img')
  fireEvent.error(img!)
  expect(first?.querySelector('img')).toBeNull()
  expect(first?.firstElementChild?.className).toBe(
    second?.firstElementChild?.className,
  )
})

it('on the night it was made, is the Sessão de hoje, with only the way back to it', () => {
  show({ latest: SESSION, today: '2026-11-21' })
  const tonight = screen.getByRole('region', { name: 'Sessão de hoje' })
  expect(tonight.textContent).toContain('Hoje · Você e Teo')
  expect(
    within(tonight).getByRole('link', { name: 'Voltar para a Sessão' }),
  ).toHaveProperty('pathname', '/sessoes/2026-11-21-1')
  expect(tonight.textContent).not.toContain('Falta contar como foi')
  expect(
    within(tonight).queryByRole('link', { name: 'Contar como foi' }),
  ).toBeNull()
})

it('puts tonight’s Sessão above the question, with "Pedir outra lista" as an outline (#1417)', () => {
  const { container } = show({ latest: SESSION, today: '2026-11-21' })
  const html = container.innerHTML
  expect(html.indexOf('Sessão de hoje')).toBeLessThan(
    html.indexOf('O que vai ser hoje?'),
  )
  expect(screen.queryByRole('link', { name: 'Pedir filme' })).toBeNull()
  expect(link('Pedir outra lista').className).not.toContain('bg-brand')
  expect(link('Voltar para a Sessão').className).toContain('bg-brand')
  expect(screen.queryByRole('region', { name: 'Última Sessão' })).toBeNull()
  expect(screen.queryByRole('link', { name: /Refazer com/ })).toBeNull()
})

it('keeps the latest Sessão below when she is not among tonight’s Presentes', () => {
  show({
    latest: {
      ...SESSION,
      attendees: [{ person: 'lia', name: 'Lia', owner: false }],
    },
    today: '2026-11-21',
  })
  expect(href('Pedir filme')).toBe('/sessoes/nova')
  expect(screen.getByRole('region', { name: 'Sessão de hoje' })).toBeTruthy()
  expect(screen.queryByRole('link', { name: 'Pedir outra lista' })).toBeNull()
})

describe('Home, the latest Sessão, its date and what comes next', () => {
  it.each([
    ['2026-11-22', 'Ontem'],
    ['2026-11-25', 'Sábado'],
    ['2026-12-01', 'Sábado, 21 nov'],
  ])('dates it from today (%s): %s', (today, label) => {
    show({ latest: SESSION, today })
    expect(card().textContent).toContain(`${label} · Você e Teo`)
  })

  it('says what a closed Sessão chose, with no Feedback to give', () => {
    show({
      latest: {
        ...SESSION,
        open: false,
        chosen: { id: 'tt2', title: 'Maré Baixa' },
      },
    })
    expect(card().textContent).toContain('Viram Maré Baixa')
    expect(card().textContent).not.toContain('Falta contar como foi')
    expect(card().querySelector('a[href$="/contar"]')).toBeNull()
  })

  it('shows how a counted Sessão went, each Presente’s line, in the card of tonight’s (#1459)', () => {
    show({
      latest: {
        ...SESSION,
        open: false,
        chosen: { id: 'tt2', title: 'Maré Baixa' },
      },
      reactions: [
        {
          person: 'bruno',
          predicted: '8,3',
          rating: '6',
          reaction: null,
          comment: null,
        },
        {
          person: 'teo',
          predicted: '7,1',
          rating: null,
          reaction: 'liked',
          comment: null,
        },
      ],
    })
    const lines = within(card()).getByRole('list', {
      name: 'O que cada um achou',
    })
    expect(
      within(lines)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual([
      'Você: previsto 8,3 · deu 6 de 10',
      'Teo: previsto 7,1 · gostou',
    ])
    expect(
      within(card()).getByRole('link', { name: 'Ver a Sessão' }),
    ).toHaveProperty('pathname', `/sessoes/${SESSION.id}`)
    expect(
      within(card()).queryByRole('list', { name: 'Filmes da Sessão' }),
    ).toBeNull()
  })
})

// Home, the setup guide:

it('sends the first visit below the minimum of the ruler to the rating mode, and from it on to Dar notas, the same page (#571, #1508)', () => {
  show(guiding({}, 0))
  expect(href(HOME.guide.steps.taste.ratingMode)).toBe('/galeria/avaliar')
  expect(screen.queryByRole('link', { name: 'Dar notas' })).toBeNull()
  cleanup()
  show(guiding({}, 0, false))
  expect(href('Dar notas')).toBe('/galeria/avaliar')
  expect(
    screen.queryByRole('link', { name: HOME.guide.steps.taste.ratingMode }),
  ).toBeNull()
})

it('has no guide from her first Nota or import on: the connector waits in Meu gosto (#1223)', () => {
  for (const home of [
    guiding({}, 12),
    guiding({ taste: 'done' }, 5),
    guiding({ taste: 'done' }, 0),
  ]) {
    render(<Home home={{ ...SET_UP, ...home }} name={<p>Seu nome?</p>} />)
    expect(guide()).toBeNull()
    expect(screen.queryByText('Conector no Claude')).toBeNull()
    expect(screen.queryByText('Seu nome?')).toBeNull()
    expect(href('Pedir filme')).toBe('/sessoes/nova')
    expect(screen.getByText('Sua primeira Sessão aparece aqui.')).toBeTruthy()
    cleanup()
  }
})

it('shows the guide to a new account only: once she was in a Sessão, it is gone (#972)', () => {
  render(
    <Home
      home={{ ...SET_UP, ...guiding({}, 0), latest: SESSION }}
      name={<p>Como quer ser chamado?</p>}
    />,
  )
  expect(guide()).toBeNull()
  // The guide asks her name: a Dono with a Sessão is not asked again.
  expect(screen.queryByText('Como quer ser chamado?')).toBeNull()
})

describe('Meu gosto, the MCP URL and skipped steps', () => {
  const start = (state: Parameters<typeof steps>[0] = {}) =>
    render(
      <MyStartSections
        start={{
          setup: {
            steps: steps(state),
            ratings: 4,
            needed: 20,
            fewRatings: true,
          },
          mcpUrl: 'https://cinema.example/mcp',
        }}
        person="bruno"
      />,
    )

  it('gives the MCP URL and how to add it in Claude, copies it and says where to paste', async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>(
      async () => undefined,
    )
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    })
    const { container } = start()
    expect(screen.getByText('https://cinema.example/mcp')).toBeTruthy()
    expect(container.textContent).toContain('Adicionar conector personalizado')
    expect(container.textContent).toContain('Este passo se marca sozinho')
    await userEvent.click(
      screen.getByRole('button', { name: 'Copiar endereço' }),
    )
    expect(writeText).toHaveBeenCalledWith('https://cinema.example/mcp')
    expect(screen.getByRole('button', { name: 'Copiado' })).toBeTruthy()
    expect(screen.getByRole('status').textContent).toBe(
      'Copiado. Cole no Claude, em Conectores.',
    )
  })

  it('says how to copy by hand when the clipboard refuses', async () => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: async () => Promise.reject(new Error('no')) },
      configurable: true,
    })
    start()
    await userEvent.click(
      screen.getByRole('button', { name: 'Copiar endereço' }),
    )
    expect(screen.getByRole('status').textContent).toContain(
      'Selecione o endereço e copie',
    )
  })

  it('keeps a skipped step closed on one line, "pulado · Retomar", with no "pular"', () => {
    const { container } = start({ taste: 'skipped' })
    expect(container.querySelector('input[value="taste"]')).toBeNull()
    const summary = container.querySelector('summary')!
    expect(summary.textContent).toBe('Meu gostopulado · RetomarFechar')
  })
})

describe('Home, the first visit (#1109)', () => {
  it('keeps Continuar assistindo and the Stremio question under the guide (#1128)', async () => {
    const { container } = render(
      <Home
        home={{ ...SET_UP, ...guiding({}, 0) }}
        shows={SHOWS}
        reminder={<section aria-label="Perguntas do Stremio" />}
        toTell="/contar"
      />,
    )
    await act(() => vi.dynamicImportSettled())
    const shows = screen.getByRole('heading', {
      name: 'Continuar assistindo',
    })
    const html = container.innerHTML
    const stremio = screen.getByRole('region', { name: 'Perguntas do Stremio' })
    expect(html.indexOf('Para começar')).toBeLessThan(
      html.indexOf('Continuar assistindo'),
    )
    expect(
      guide()!.compareDocumentPosition(stremio) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
    expect(shows).toBeTruthy()
    // The rest still waits for her first Nota.
    expect(screen.queryByRole('link', { name: 'Pedir filme' })).toBeNull()
    expect(screen.queryByRole('list', { name: 'Mais em Hoje' })).toBeNull()
  })

  it('with no show and no question, the first visit is still the guide alone', () => {
    const { container } = render(
      <Home
        home={{ ...SET_UP, ...guiding({}, 0) }}
        shows={{ ...SHOWS, watching: [] }}
        reminder={null}
      />,
    )
    expect(container.querySelectorAll('main > *')).toHaveLength(1)
  })
})

describe('Home after onboarding steps', () => {
  it('keeps what comes after for once she has a Nota', () => {
    show(guiding({}, 1))
    expect(href('Pedir filme')).toBe('/sessoes/nova')
  })

  it('an import with no Nota counted yet opens the rest too', () => {
    show(guiding({ taste: 'done' }, 0))
    expect(href('Pedir filme')).toBe('/sessoes/nova')
  })

  it('Meu gosto skipped before a Nota: the home asks for a film, with no guide and no connector', () => {
    show(guiding({ taste: 'skipped' }, 0))
    expect(href('Pedir filme')).toBe('/sessoes/nova')
    expect(guide()).toBeNull()
  })

  it('leaves "Para contar" out until she has Notas, and the rest of Hoje after the first visit', () => {
    const more = () => screen.queryByRole('list', { name: 'Mais em Hoje' })
    const toTell = () => screen.queryByRole('link', { name: /Para contar/ })
    render(<Home home={{ ...SET_UP, ...guiding({}, 0) }} toTell="/contar" />)
    expect(more()).toBeNull()
    cleanup()
    render(
      <Home
        home={{ ...SET_UP, ...guiding({ taste: 'skipped' }, 0) }}
        toTell="/contar"
      />,
    )
    expect(more()).toBeTruthy()
    expect(toTell()).toBeNull()
    cleanup()
    render(<Home home={{ ...SET_UP, ...guiding({}, 1) }} toTell="/contar" />)
    expect(toTell()?.getAttribute('href')).toBe('/contar')
  })
})
