// The home: the counter, the latest Sessão and, before her first Nota,
// the setup guide alone.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { Home } from './home'
import { HOME } from './home.copy'
import { HOME_DATA, LATEST, MCP_URL, setupOf } from './home.fixture'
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

/** Opens on the question and "Pedir filme", the one velvet button and
 * the one way in: the Dica's link went (#1480). */
const asksFirst = async (canvasElement: HTMLElement) => {
  const ask = within(canvasElement).getByRole('region', {
    name: 'O que vai ser hoje?',
  })
  await expect(within(ask).getByRole('heading', { level: 1 }).textContent).toBe(
    'O que vai ser hoje?',
  )
  await expect(hrefOf(canvasElement, 'Pedir filme')).toBe('/sessoes/nova')
  await expect(
    within(canvasElement).queryByRole('link', { name: 'Me dá uma dica' }),
  ).toBeNull()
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
  const again = within(card).getByRole('link', { name: /Refazer com/ })
  await expect(again.textContent).toBe('Refazer com: Você e Teo, até 2h')
  await expect(again.getAttribute('href')).toBe(
    '/sessoes/nova?repetir=2026-11-21-1',
  )
}

/** Before the first Nota: no empty counter, "Traga o seu gosto" with a
 * card per source (#1512), one call to action, the connector waiting. */
const firstVisit = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  await expect(screen.queryByRole('img', { name: /de 20 Notas/ })).toBeNull()
  await expect(guideOf(canvasElement).textContent).toContain(
    HOME.guide.steps.taste.bring.title,
  )
  await expect(
    screen.queryByText('Sua primeira Sessão aparece aqui.'),
  ).toBeNull()
  await expect(velvet(canvasElement)).toEqual([
    HOME.guide.steps.taste.ratingMode,
  ])
  await expect(hrefOf(canvasElement, /^Letterboxd/)).toBe(
    '/meu-gosto/importar?fonte=letterboxd',
  )
  await expect(
    screen.queryByRole('button', { name: 'Ver como conectar' }),
  ).toBeNull()
  await expect(screen.queryByRole('list', { name: 'Mais em Hoje' })).toBeNull()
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

/** The shelves the server waited for (`?prateleiras=agora`, the no-JS
 * link of #1280): drawn at once, with no skeleton first. */
export const ShelvesFromTheServer: Story = {
  args: { shelves: SHELVES_DATA },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('region', { name: 'Para você' }),
    ).toBeVisible()
  },
}

export const ShelvesLoading: Story = {
  args: { shelves: new Promise(() => {}) },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('status')).toBeVisible()
  },
}

/** Below the Notas minimum the engine gives no shelf: no skeleton while
 * it answers, the line toward the goal at once, on a solid card (#1365). */
export const BelowTheNotasMinimum: Story = {
  args: {
    home: { ...HOME_DATA, setup: setupOf({ taste: 'done' }, 11) },
    shelves: new Promise(() => {}),
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.queryByRole('status')).toBeNull()
    await expect(canvasElement.querySelector('[aria-busy]')).toBeNull()
    await expect(
      page.getByRole('region', { name: 'Suas Prateleiras' }),
    ).toBeVisible()
    await expect(canvasElement.querySelector('.border-dashed')).toBeNull()
  },
}

/** A Sessão opened today: nothing to tell yet, only the way back to it
 * (#936, #1365). */
export const WithTodaysSession: Story = {
  args: { home: { ...HOME_DATA, today: LATEST.date } },
  play: async ({ canvasElement }) => {
    const card = within(canvasElement).getByRole('region', {
      name: 'Sessão de hoje',
    })
    await expect(
      within(card).getByRole('link', { name: 'Voltar para a Sessão' }),
    ).toHaveAttribute('href', '/sessoes/2026-11-21-1')
    await expect(
      within(card).queryByRole('link', { name: 'Contar como foi' }),
    ).toBeNull()
    await expect(card.textContent).not.toContain('Falta contar como foi')
    // First, with the one velvet; asking again is an outline (#1417).
    await expect(velvet(canvasElement)).toEqual(['Voltar para a Sessão'])
    await expect(hrefOf(canvasElement, 'Pedir outra lista')).toBe(
      '/sessoes/nova',
    )
    const html = canvasElement.innerHTML
    await expect(html.indexOf('Sessão de hoje')).toBeLessThan(
      html.indexOf('O que vai ser hoje?'),
    )
    await expect(
      within(canvasElement).queryByRole('region', { name: 'Última Sessão' }),
    ).toBeNull()
  },
}

/** Right after her first import (5 Notas, Meu gosto done by it): one
 * velvet button, the shelves' line toward the goal, no guide and no
 * connector, which waits in Meu gosto (#1223). */
export const AfterTheFirstImport: Story = {
  args: {
    home: { ...HOME_DATA, latest: null, setup: setupOf({ taste: 'done' }, 5) },
    shelves: Promise.resolve({ hidden: true, shelves: [] }),
    toTell: '/sessoes?filtro=para-contar',
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await asksFirst(canvasElement)
    await expect(
      page.queryByRole('region', { name: 'Para começar' }),
    ).toBeNull()
    await expect(page.queryByText('Conector no Claude')).toBeNull()
    await expect(page.queryByText(MCP_URL)).toBeNull()
    await expect(
      await page.findByRole('region', { name: 'Suas Prateleiras' }),
    ).toBeVisible()
    await expect(
      page.getByText('Sua primeira Sessão aparece aqui.'),
    ).toBeVisible()
  },
}

/** A Dono who only opened Sessões for the child she cares for: the home
 * shows the latest of them, not the first visit's guide (#1223). */
export const ChildsSessions: Story = {
  args: {
    home: {
      ...HOME_DATA,
      setup: setupOf({}, 0),
      latest: {
        ...LATEST,
        attendees: [{ person: 'lia', name: 'Lia', owner: false }],
      },
    },
    shelves: Promise.resolve({ hidden: true, shelves: [] }),
  },
  play: async ({ canvasElement }) => {
    await asksFirst(canvasElement)
    await expect(
      within(canvasElement).queryByRole('region', { name: 'Para começar' }),
    ).toBeNull()
    await expect(cardOf(canvasElement).textContent).toContain('Ontem · Lia')
  },
}
