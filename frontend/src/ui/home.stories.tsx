// The home: the counter, the latest Sessão and, while a step is pending,
// the setup guide.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { Home } from './home'
import { HOME } from './home.copy'
import { HOME_DATA, MCP_URL, setupOf } from './home.fixture'
import { SHELVES_DATA } from './shelves.fixture'

const meta = {
  component: Home,
  parameters: { layout: 'fullscreen' },
  args: { home: HOME_DATA },
} satisfies Meta<typeof Home>

export default meta

type Story = StoryObj<typeof meta>

const hrefOf = (canvasElement: HTMLElement, name: string | RegExp) =>
  within(canvasElement).getByRole('link', { name }).getAttribute('href')
const guideOf = (canvasElement: HTMLElement) =>
  within(canvasElement).getByRole('region', { name: 'Para começar' })
const cardOf = (canvasElement: HTMLElement) =>
  within(canvasElement).getByRole('region', { name: 'Última Sessão' })
/** The velvet buttons and links of the page (The One Velvet Rule). */
const velvet = (canvasElement: HTMLElement) =>
  [...canvasElement.querySelectorAll('a.bg-brand, button.bg-brand')].map(
    (a) => a.textContent,
  )

/** Opens on the question and "Pedir filme", the one velvet button, with
 * the Dica under it (#1179). */
const asksFirst = async (canvasElement: HTMLElement) => {
  const ask = within(canvasElement).getByRole('region', {
    name: 'O que vai ser hoje?',
  })
  await expect(within(ask).getByRole('heading', { level: 1 }).textContent).toBe(
    'O que vai ser hoje?',
  )
  await expect(hrefOf(canvasElement, 'Pedir filme')).toBe('/sessoes/nova')
  await expect(hrefOf(canvasElement, 'Me dá uma dica')).toBe('/dica')
  await expect(velvet(canvasElement)).toEqual(['Pedir filme'])
}

/** The latest Sessão under "pedir filme", dated from today, with its
 * films, the way to tell how it went and the same request again. */
const latestSession = async (canvasElement: HTMLElement) => {
  const card = cardOf(canvasElement)
  await expect(
    within(card).getByRole('link', { name: /Última Sessão/ }),
  ).toHaveProperty('pathname', '/sessoes/2026-11-21-1')
  await expect(card.textContent).toContain('Ontem · Você e Teo')
  await expect(card.textContent).toContain('algo leve')
  await expect(card.textContent).toContain('Falta contar como foi')
  await expect(
    within(card).getByRole('link', { name: 'Contar como foi' }),
  ).toHaveProperty('pathname', '/sessoes/2026-11-21-1/contar')
  const html = canvasElement.innerHTML
  await expect(html.indexOf('Pedir filme')).toBeLessThan(
    html.indexOf('Última Sessão'),
  )
  // #345: the last word never on a line of its own.
  await expect(
    within(card).getByText('Viram algum? Conte qual e o que cada um achou.')
      .className,
  ).toContain('text-pretty')
  const films = within(card).getByRole('list', { name: 'Filmes da Sessão' })
  await expect(
    within(films)
      .getAllByRole('link')
      .map((a) => [a.textContent, a.getAttribute('href')]),
  ).toEqual([
    ['1O Farol de Areia', '/sessoes/2026-11-21-1#filme-tt1'],
    ['2Maré Baixa', '/sessoes/2026-11-21-1#filme-tt2'],
  ])
  const again = within(card).getByRole('link', { name: /Pedir de novo/ })
  await expect(again.textContent).toBe('Pedir de novo: Você e Teo, até 2h')
  await expect(again.getAttribute('href')).toBe(
    '/sessoes/nova?repetir=2026-11-21-1',
  )
}

/** Meu gosto pending: what it buys her, both ways to do it, a "pular" on
 * each pending step, and the rating mode below the ruler's minimum (#571). */
const pendingSteps = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  const region = guideOf(canvasElement)
  await expect(region.textContent).toContain('a lista sai só com palpites')
  const skips = region.querySelectorAll('form[action="/inicio/pular"]')
  await expect(
    [...skips].map((form) => [
      form.getAttribute('method'),
      form.querySelector<HTMLInputElement>('input[name="passo"]')?.value,
    ]),
  ).toEqual([
    ['post', 'taste'],
    ['post', 'connector'],
  ])
  await expect(
    screen.getByRole('button', { name: 'Pular: Meu gosto' }),
  ).toBeTruthy()
  await expect(hrefOf(canvasElement, 'Importar')).toBe('/meu-gosto/importar')
  await expect(hrefOf(canvasElement, HOME.guide.steps.taste.ratingMode)).toBe(
    '/galeria/avaliar',
  )
  await expect(screen.queryByRole('link', { name: 'Dar notas' })).toBeNull()
  // Never blocks: "pedir filme" comes before the guide.
  const html = canvasElement.innerHTML
  await expect(html.indexOf('Pedir filme')).toBeLessThan(
    html.indexOf('Para começar'),
  )
  // The one goal every screen says (#923).
  await expect(screen.getByRole('img', { name: '4 de 20 Notas' })).toBeTruthy()
  await expect(velvet(canvasElement)).toEqual(['Pedir filme'])
}

/** Says what the connector is even behind Meu gosto, and folds how to
 * add it: the focus goes in, and comes back to the opener. */
const connectorFold = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  await expect(canvasElement.textContent).toContain(
    'Para pedir filme conversando com o Claude',
  )
  await expect(canvasElement.textContent).not.toContain(MCP_URL)
  // Closed, "Pular" sits beside the toggle.
  const opener = screen.getByRole('button', { name: 'Ver como conectar' })
  await expect(opener.getAttribute('aria-expanded')).toBe('false')
  await expect(
    opener.parentElement?.querySelector('input[value="connector"]'),
  ).toBeTruthy()
  await userEvent.click(opener)
  await expect(canvasElement.textContent).toContain(MCP_URL)
  await expect(document.activeElement).toBe(
    canvasElement.querySelector('#como-conectar'),
  )
  // Open, "Fechar" comes last, after Copiar endereço and Pular.
  const row = screen.getByRole('button', { name: 'Fechar' }).parentElement!
  await expect(
    [...row.querySelectorAll('button')].map((b) => b.textContent),
  ).toEqual(['Copiar endereço', 'Pular', 'Fechar'])
  await userEvent.click(screen.getByRole('button', { name: 'Fechar' }))
  await expect(canvasElement.textContent).not.toContain(MCP_URL)
  await expect(document.activeElement).toBe(
    screen.getByRole('button', { name: 'Ver como conectar' }),
  )
}

/** Before the first Nota: how long it takes instead of ten empty dots,
 * one call to action, the import a plain link, the connector waiting. */
const firstVisit = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  await expect(screen.queryByRole('img', { name: /de 20 Notas/ })).toBeNull()
  await expect(guideOf(canvasElement).textContent).toContain(
    'Leva uns 2 minutos.',
  )
  await expect(
    screen.queryByText('Sua primeira Sessão aparece aqui.'),
  ).toBeNull()
  await expect(velvet(canvasElement)).toEqual([
    HOME.guide.steps.taste.ratingMode,
  ])
  await expect(hrefOf(canvasElement, 'Importar')).toBe('/meu-gosto/importar')
  await expect(
    screen.queryByRole('button', { name: 'Ver como conectar' }),
  ).toBeNull()
  await expect(screen.queryByRole('list', { name: 'Mais em Hoje' })).toBeNull()
}

/** Meu gosto done, below the minimum: two steps with their states, the
 * MCP URL and how to add it, each how-to step at the full measure (#345). */
const halfway = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  const region = guideOf(canvasElement)
  await expect(
    within(region)
      .getAllByRole('heading', { level: 3 })
      .map((h) => h.textContent),
  ).toEqual(['Meu gostofeito, 10 notas', 'Conector no Claude, falta fazer'])
  await expect(within(region).queryByRole('progressbar')).toBeNull()
  await expect(region.textContent).not.toContain('palpites')
  await expect(hrefOf(canvasElement, HOME.guide.steps.taste.ratingMode)).toBe(
    '/galeria/avaliar',
  )
  await expect(screen.getByText(MCP_URL)).toBeTruthy()
  await expect(canvasElement.textContent).toContain(
    'Adicionar conector personalizado',
  )
  await expect(canvasElement.textContent).toContain(
    'Este passo se marca sozinho',
  )
  for (const line of HOME.guide.how) {
    const item = screen.getByText(line)
    await expect(item.tagName).toBe('LI')
    await expect(item.className).not.toMatch(/text-(?:pretty|balance)/u)
  }
}

export const SetUp: Story = {
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).queryByRole('region', { name: 'Para começar' }),
    ).toBeNull()
    await asksFirst(canvasElement)
    await latestSession(canvasElement)
  },
}

export const Guiding: Story = {
  args: { home: { ...HOME_DATA, latest: null, setup: setupOf({}, 4) } },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('region', { name: 'Para começar' }),
    ).toBeVisible()
    await pendingSteps(canvasElement)
    await connectorFold(canvasElement)
  },
}

/** Before her first Nota: the guide alone, one call to action, no
 * connector and no "Para contar" (#1109). */
export const FirstVisit: Story = {
  args: {
    home: { ...HOME_DATA, latest: null, setup: setupOf({}, 0) },
    toTell: '/sessoes?filtro=para-contar',
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('region', { name: 'Para começar' }),
    ).toBeVisible()
    await expect(page.queryByRole('link', { name: 'Pedir filme' })).toBeNull()
    await expect(page.queryByText('Conector no Claude')).toBeNull()
    await expect(page.queryByRole('link', { name: /Para contar/ })).toBeNull()
    await expect(
      page.getByRole('link', { name: 'Avaliar o que já vi' }),
    ).toBeVisible()
    await firstVisit(canvasElement)
  },
}

export const HalfwayThroughTheGuide: Story = {
  args: {
    home: { ...HOME_DATA, latest: null, setup: setupOf({ taste: 'done' }, 10) },
  },
  play: async ({ canvasElement }) => {
    await halfway(canvasElement)
  },
}

export const WithMoreOfToday: Story = {
  args: { toTell: '/sessoes?filtro=para-contar' },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('link', { name: /Para contar/ }),
    ).toBeVisible()
  },
}

export const WithShelves: Story = {
  args: { shelves: Promise.resolve(SHELVES_DATA) },
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByRole('region', { name: 'Para você' }),
    ).toBeVisible()
  },
}

export const ShelvesLoading: Story = {
  args: { shelves: new Promise(() => {}) },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('status')).toBeVisible()
  },
}
