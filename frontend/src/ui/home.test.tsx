// @vitest-environment happy-dom
// The home after the layout pass (#219, map #218): the counter to ask for
// a film first, the latest Sessão with its Feedback, and the setup guide as
// one list of three steps while a step is pending.
import {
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
import { HOME } from './home.copy'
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

/** The velvet buttons and links of the page (The One Velvet Rule). */
const velvet = (container: HTMLElement) =>
  container.querySelectorAll('a.bg-brand, button.bg-brand')

describe('Home', () => {
  it('opens on the question and "Pedir filme", the one velvet button', () => {
    const { container } = show()
    const ask = screen.getByRole('region', { name: 'O que vai ser hoje?' })
    expect(within(ask).getByRole('heading', { level: 1 }).textContent).toBe(
      'O que vai ser hoje?',
    )
    expect(href('Pedir filme')).toBe('/sessoes/nova')
    expect(velvet(container)).toHaveLength(1)
  })

  it('has no list of screens: the tabs lead to them', () => {
    show()
    expect(screen.queryByRole('navigation')).toBeNull()
    expect(
      screen
        .getAllByRole('link')
        .map((a) => a.getAttribute('href'))
        .every((href) => href === '/sessoes/nova' || href === '/dica'),
    ).toBe(true)
  })

  it('offers the Dica under "Pedir filme" (#1179)', () => {
    show()
    expect(href('Me dá uma dica')).toBe('/dica')
  })

  it('says where the first Sessão will show, once the guide is out of the way', () => {
    show()
    expect(screen.getByText('Sua primeira Sessão aparece aqui.')).toBeTruthy()
  })

  it('hides the guide once no step is pending, skipped ones included', () => {
    show()
    expect(guide()).toBeNull()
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

it('asks first how each stale Sessão went, and not again in its stub (#546)', () => {
  const { container } = show({ latest: SESSION, stale: STALE })
  const asked = screen.getByRole('region', { name: 'Sessões para contar' })
  expect(within(asked).getByRole('heading').textContent).toBe(
    'Como foi a Sessão de Ontem?',
  )
  expect(container.innerHTML.indexOf('Como foi')).toBeLessThan(
    container.innerHTML.indexOf('Pedir filme'),
  )
  expect(card().textContent).not.toContain('Falta contar como foi')
  expect(screen.getAllByRole('link', { name: 'Contar como foi' })).toHaveLength(
    1,
  )
})

it('shows it under "pedir filme", with its films and the way to tell how it went', () => {
  const { container } = show({ latest: SESSION })
  expect(
    within(card()).getByRole('link', { name: /Última Sessão/ }),
  ).toHaveProperty('pathname', '/sessoes/2026-11-21-1')
  expect(card().textContent).toContain('Ontem · Você e Teo')
  expect(card().textContent).toContain('algo leve')
  expect(card().textContent).toContain('Falta contar como foi')
  expect(
    within(card()).getByRole('link', { name: 'Contar como foi' }),
  ).toHaveProperty('pathname', '/sessoes/2026-11-21-1/contar')
  const html = container.innerHTML
  expect(html.indexOf('Pedir filme')).toBeLessThan(
    html.indexOf('Última Sessão'),
  )
})

it('keeps the last word of "Viram algum?" off a line of its own (#345)', () => {
  show({ latest: SESSION })
  expect(
    within(card()).getByText('Viram algum? Conte qual e o que cada um achou.')
      .className,
  ).toContain('text-pretty')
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

it('on the night it was made, leads back to the Cartaz first, and the Feedback is a link', () => {
  show({ latest: SESSION, today: '2026-11-21' })
  expect(card().textContent).toContain('Hoje · Você e Teo')
  expect(
    within(card()).getByRole('link', { name: 'Ver o Cartaz' }),
  ).toHaveProperty('pathname', '/sessoes/2026-11-21-1')
  expect(card().textContent).not.toContain('Falta contar como foi')
  expect(
    within(card()).getByRole('link', { name: 'Contar como foi' }),
  ).toBeTruthy()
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

  it('asks for the same request again, filled as that Sessão was asked', () => {
    show({ latest: { ...SESSION, constraints: ['até 2h'] } })
    const again = within(card()).getByRole('link', { name: /Pedir de novo/ })
    expect(again.textContent).toBe('Pedir de novo: Você e Teo, até 2h')
    expect(again.getAttribute('href')).toBe(
      '/sessoes/nova?repetir=2026-11-21-1',
    )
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
})

// Home, the setup guide:
it('lists two steps, each with its state, under what the guide buys her', () => {
  show(guiding({ taste: 'done', import: 'skipped' }, 12))
  const region = guide()!
  expect(
    within(region)
      .getAllByRole('heading', { level: 3 })
      .map((h) => h.textContent),
  ).toEqual(['Meu gostofeito, 12 notas', 'Conector no Claude, falta fazer'])
  expect(within(region).queryByRole('progressbar')).toBeNull()
})

it('says what Meu gosto buys her only while it is pending', () => {
  show(guiding())
  expect(guide()!.textContent).toContain('a lista sai só com palpites')
  cleanup()
  show(guiding({ taste: 'done' }, 12))
  expect(guide()!.textContent).not.toContain('palpites')
  cleanup()
  show(guiding({ taste: 'skipped' }))
  expect(guide()!.textContent).not.toContain('palpites')
})

it('gives Meu gosto both ways to do it, and each pending step a "pular"', () => {
  show(guiding())
  const region = guide()!
  const skips = region.querySelectorAll('form[action="/inicio/pular"]')
  expect(
    [...skips].map((form) => [
      form.getAttribute('method'),
      form.querySelector<HTMLInputElement>('input[name="passo"]')?.value,
    ]),
  ).toEqual([
    ['post', 'taste'],
    ['post', 'connector'],
  ])
  expect(screen.getByRole('button', { name: 'Pular: Meu gosto' })).toBeTruthy()
  expect(href('Importar')).toBe('/meu-gosto/importar')
})

it('sends a Dono below the minimum of the ruler to the rating mode (#571)', () => {
  show(guiding())
  expect(href(HOME.guide.steps.taste.ratingMode)).toBe('/galeria/avaliar')
  expect(screen.queryByRole('link', { name: 'Dar notas' })).toBeNull()
  cleanup()
  // Meu gosto done with 12 Notas, still below the minimum.
  show(guiding({ taste: 'done' }, 12))
  expect(href(HOME.guide.steps.taste.ratingMode)).toBe('/galeria/avaliar')
})

it('keeps "Dar notas" from the minimum of the ruler on (#571)', () => {
  show(guiding({}, 4, false))
  expect(href('Dar notas')).toBe('/meu-gosto/notas')
  expect(
    screen.queryByRole('link', { name: HOME.guide.steps.taste.ratingMode }),
  ).toBeNull()
  cleanup()
  show(guiding({ taste: 'done' }, 25, false))
  expect(
    screen.queryByRole('link', { name: HOME.guide.steps.taste.ratingMode }),
  ).toBeNull()
})

it('says what the connector is even behind Meu gosto, and folds how to add it', async () => {
  const { container } = show(guiding())
  // The one goal every screen says (#923).
  expect(screen.getByRole('img', { name: '4 de 20 Notas' })).toBeTruthy()
  expect(container.textContent).toContain(
    'Para pedir filme conversando com o Claude',
  )
  expect(container.textContent).not.toContain('https://cinema.example/mcp')
  expect(velvet(container)).toHaveLength(1)
  expect(velvet(container)[0]?.textContent).toBe('Pedir filme')
  // Closed, "Pular" sits beside the toggle.
  const opener = screen.getByRole('button', { name: 'Ver como conectar' })
  expect(opener.getAttribute('aria-expanded')).toBe('false')
  expect(
    opener.parentElement?.querySelector('input[value="connector"]'),
  ).toBeTruthy()
  await userEvent.click(opener)
  expect(container.textContent).toContain('https://cinema.example/mcp')
  const body = container.querySelector('#como-conectar')!
  expect(document.activeElement).toBe(body)
  // Open, "Fechar" comes last, after Copiar endereço and Pular.
  const row = screen.getByRole('button', { name: 'Fechar' }).parentElement!
  expect([...row.querySelectorAll('button')].map((b) => b.textContent)).toEqual(
    ['Copiar endereço', 'Pular', 'Fechar'],
  )
  await userEvent.click(screen.getByRole('button', { name: 'Fechar' }))
  expect(container.textContent).not.toContain('https://cinema.example/mcp')
  expect(document.activeElement).toBe(
    screen.getByRole('button', { name: 'Ver como conectar' }),
  )
})

it('shows the guide to a new account only: once she was in a Sessão, it is gone, steps pending or not (#972)', () => {
  show({ ...guiding({}, 12), latest: SESSION })
  expect(guide()).toBeNull()
  // The guide asks her name: a Dono with a Sessão is not asked again.
  render(
    <Home
      home={{ ...SET_UP, ...guiding(), latest: SESSION }}
      name={<p>Como quer ser chamado?</p>}
    />,
  )
  expect(screen.queryByText('Como quer ser chamado?')).toBeNull()
})

it('at zero Notas, says how long it takes instead of ten empty dots', () => {
  show(guiding({}, 0))
  expect(screen.queryByRole('img', { name: /de 20 Notas/ })).toBeNull()
  expect(guide()!.textContent).toContain('Leva uns 2 minutos.')
})

describe('Home, the setup guide, the MCP URL and skipped steps', () => {
  it('gives the MCP URL and how to add it in Claude, copies it and says where to paste', async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>(
      async () => undefined,
    )
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    })
    const { container } = show(guiding({ taste: 'done' }))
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

  it('runs each how-to step to the full measure, with no rewrapped lines (#345)', () => {
    show(guiding({ taste: 'done' }))
    for (const line of HOME.guide.how) {
      const item = screen.getByText(line)
      expect(item.tagName).toBe('LI')
      expect(item.className).not.toMatch(/text-(?:pretty|balance)/u)
    }
  })

  it('says how to copy by hand when the clipboard refuses', async () => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: async () => Promise.reject(new Error('no')) },
      configurable: true,
    })
    show(guiding({ taste: 'done' }))
    await userEvent.click(
      screen.getByRole('button', { name: 'Copiar endereço' }),
    )
    expect(screen.getByRole('status').textContent).toContain(
      'Selecione o endereço e copie',
    )
  })

  it('keeps a skipped step closed on one line, "pulado · Retomar", with no "pular"', () => {
    show(guiding({ taste: 'skipped' }))
    const region = guide()!
    expect(region.querySelector('input[value="taste"]')).toBeNull()
    const summary = region.querySelector('summary')!
    expect(summary.textContent).toBe('Meu gostopulado · RetomarFechar')
  })

  it("leaves the engine's import step out: an import alone does not hold the guide open", () => {
    show(guiding({ taste: 'done', connector: 'done' }))
    expect(guide()).toBeNull()
  })
})

describe('Home, the setup guide, never blocking', () => {
  it('never blocks: "pedir filme" comes before the guide', () => {
    const { container } = show(guiding())
    const html = container.innerHTML
    expect(html.indexOf('Pedir filme')).toBeLessThan(
      html.indexOf('Para começar'),
    )
  })
})

describe('Home, the first visit (#1109)', () => {
  it('before the first Nota, shows only the guide, with one call to action', () => {
    const { container } = show(guiding({}, 0))
    expect(guide()).toBeTruthy()
    expect(screen.queryByRole('link', { name: 'Pedir filme' })).toBeNull()
    expect(screen.queryByText('Sua primeira Sessão aparece aqui.')).toBeNull()
    // The one velvet: rating what she saw; the import is a plain link.
    expect([...velvet(container)].map((a) => a.textContent)).toEqual([
      HOME.guide.steps.taste.ratingMode,
    ])
    expect(href('Importar')).toBe('/meu-gosto/importar')
    // The connector waits for her Notas.
    expect(container.textContent).not.toContain('Conector no Claude')
    expect(
      screen.queryByRole('button', { name: 'Ver como conectar' }),
    ).toBeNull()
  })

  it('keeps Continuar assistindo and the Stremio question under the guide (#1128)', () => {
    const { container } = render(
      <Home
        home={{ ...SET_UP, ...guiding({}, 0) }}
        shows={SHOWS}
        reminder={<section aria-label="Perguntas do Stremio" />}
        toTell="/contar"
      />,
    )
    const html = container.innerHTML
    const shows = screen.getByRole('heading', { name: 'Continuar assistindo' })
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

  it('keeps what comes after for once she has a Nota', () => {
    show(guiding({}, 1))
    expect(href('Pedir filme')).toBe('/sessoes/nova')
    expect(guide()!.textContent).toContain('Conector no Claude')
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
