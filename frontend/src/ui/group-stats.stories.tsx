// A group's Estatísticas page (#623): two Presentes, four, no Feedback yet,
// no Session at all, and the engine out.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { GroupStatsScreen } from './group-stats'
import { FOUR, NEVER, NO_FEEDBACK, TWO } from './group-stats.fixture'

const meta = {
  component: GroupStatsScreen,
  parameters: { layout: 'fullscreen', axe: true },
  args: { slugs: ['bruno', 'iara'], page: TWO },
} satisfies Meta<typeof GroupStatsScreen>

export default meta

type Story = StoryObj<typeof meta>

/** Lists each Filme escolhido with the reactions and who pulled it. */
const chosenAndPulled = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  const region = (name: string) => within(screen.getByRole('region', { name }))
  const chosen = region('Filmes escolhidos')
  const first = within(chosen.getAllByRole('listitem')[0]!)
  await expect(
    first.getByRole('link', { name: 'Quermesse' }).getAttribute('href'),
  ).toBe('/sessoes/2026-11-18-iara')
  // Teo, outside the group, by name and never by slug (#1233).
  await expect(
    first.getByText(/Bruno 8 de 10 · Iara gostou · Teo 6 de 10/),
  ).toBeTruthy()
  await expect(first.getByText('puxou: Iara')).toBeTruthy()
  await expect(chosen.getByText('puxou: Bruno e Iara')).toBeTruthy()
  const pulled = region('Puxou a escolha').getAllByRole('listitem')
  await expect(pulled.map((row) => row.textContent)).toEqual([
    'Bruno2',
    'Iara2',
  ])
  await expect(
    region('Mais trocados').getByText('As Horas Lentas', {
      ignore: '[aria-hidden="true"]',
    }),
  ).toBeTruthy()
  await expect(
    region('Mais trocados').getAllByText('trocado por Iara')[0],
  ).toBeTruthy()
  await expect(region('Climas pedidos').getByText('leve')).toBeTruthy()
  await expect(region('Restrições pedidas').getByText('até 2h')).toBeTruthy()
}

/** Gives each one’s Satisfação, Apostas and the Compatibilidade grid. */
const satisfactionBetsAndGrid = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  const region = (name: string) => within(screen.getByRole('region', { name }))
  const satisfaction = region('Satisfação')
  const table = within(satisfaction.getByRole('table'))
  await expect(
    table.getAllByRole('columnheader').map((cell) => cell.textContent),
  ).toEqual(['Sessão', 'Bruno', 'Iara', 'Teo', 'Rosa'])
  await expect(
    table.getAllByRole('cell').map((cell) => cell.textContent),
  ).toEqual(['90%', '70%', '50%', '0%'])
  const bets = region('Apostas')
  await expect(bets.getByText(/100% · 1 acerto, 0 fracassos/)).toBeTruthy()
  await expect(bets.getAllByText('sem Aposta com resultado')).toHaveLength(2)
  const grid = within(region('Compatibilidade').getByRole('table'))
  const rosa = within(
    grid.getByRole('rowheader', { name: 'Rosa' }).closest('tr')!,
  )
  await expect(
    rosa.getAllByRole('cell').map((cell) => cell.textContent),
  ).toEqual(['poucos filmes', '40% · 1 filme', 'poucos filmes', '—'])
}

/** Tells a day with two Sessions apart on the Satisfação. */
const twoSessionsOfADay = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  const region = (name: string) => within(screen.getByRole('region', { name }))
  const rows = within(region('Satisfação').getByRole('table'))
    .getAllByRole('rowheader')
    .map((cell) => cell.textContent)
  await expect(new Set(rows).size).toBe(3)
}

/** Says nothing was told yet, and keeps what was asked. */
const nothingTold = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  const region = (name: string) => within(screen.getByRole('region', { name }))
  await expect(
    region('Filmes escolhidos').getByText(/Nenhuma Sessão contada ainda/),
  ).toBeTruthy()
  // No line to draw: no Satisfação section (#1362).
  await expect(screen.queryByRole('region', { name: 'Satisfação' })).toBeNull()
  await expect(
    screen.queryByRole('region', { name: 'Puxou a escolha' }),
  ).toBeNull()
  await expect(region('Climas pedidos').getByText('leve')).toBeTruthy()
}

/** Names the group and counts its Sessions. */
const nameAndTiles = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  await expect(
    screen.getByRole('heading', {
      level: 1,
      name: 'Estatísticas de Bruno e Iara',
    }),
  ).toBeTruthy()
  await expect(
    screen.getByRole('link', { name: 'Você' }).getAttribute('href'),
  ).toBe('/voce')
  for (const [value, label] of [
    ['4', 'Sessões'],
    ['3', 'contadas'],
    ['3', 'filmes escolhidos'],
  ])
    await expect(
      screen.getByText(label, { selector: 'span' }).previousSibling
        ?.textContent,
    ).toBe(value)
  // 1,8 lists a Sessão, in words (#1428).
  await expect(
    screen.getByText('Cada Sessão precisou, em média, de 1 refazer.'),
  ).toBeTruthy()
}

/** Links the group’s Retrospectivas on offer (#625). */
const retrospectivas = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  await expect(
    screen
      .getByRole('link', { name: 'Retrospectiva de 2025' })
      .getAttribute('href'),
  ).toBe('/estatisticas/retrospectiva/2025?p=bruno,iara')
}

export const TwoPresentes: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await nameAndTiles(canvasElement)
    await retrospectivas(canvasElement)
    await chosenAndPulled(canvasElement)
    await twoSessionsOfADay(canvasElement)
    const chosen = within(
      canvas.getByRole('region', { name: 'Filmes escolhidos' }),
    )
    await expect(
      chosen.getByText('Quermesse', { ignore: '[aria-hidden="true"]' }),
    ).toBeVisible()
    // The grid is both ways: Bruno's row and Iara's.
    await expect(canvas.getAllByText('82% · 14 filmes')).toHaveLength(2)
  },
}

export const FourPresentes: Story = {
  args: { slugs: ['bruno', 'iara', 'teo', 'rosa'], page: FOUR },
  play: ({ canvasElement }) => satisfactionBetsAndGrid(canvasElement),
}

/** As the Dono who looks sees her own group (#1096). */
export const AsTheViewer: Story = {
  args: { viewer: 'bruno' },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('heading', {
        level: 1,
        name: 'Suas estatísticas com Iara',
      }),
    ).toBeVisible()
    await expect(
      within(canvasElement).getByText(/As Sessões que você e Iara dividiram/),
    ).toBeVisible()
    // "Você" in the body too, never her own name (#1233).
    const chosen = within(
      within(canvasElement).getByRole('region', { name: 'Filmes escolhidos' }),
    )
    await expect(chosen.getByText(/Você 8 de 10 · Iara gostou/)).toBeVisible()
    await expect(chosen.getByText('puxou: você e Iara')).toBeVisible()
    await expect(
      within(
        within(canvasElement).getByRole('region', { name: 'Apostas' }),
      ).getByText('Você'),
    ).toBeVisible()
  },
}

export const NoFeedbackYet: Story = {
  args: { page: NO_FEEDBACK },
  play: ({ canvasElement }) => nothingTold(canvasElement),
}

export const NoSession: Story = {
  args: { page: NEVER },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(
        'Bruno e Iara ainda não dividiram uma Sessão.',
      ),
    ).toBeVisible()
  },
}

export const NoSessionAsTheViewer: Story = {
  args: { page: NEVER, viewer: 'bruno' },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(
        'Você e Iara ainda não dividiram uma Sessão.',
      ),
    ).toBeVisible()
  },
}

const ALONE_NEVER = {
  ...NEVER,
  people: [NEVER.people[0]!],
  stats: { ...NEVER.stats, people: ['bruno'] },
}

/** One Pessoa who was never in a Session. */
export const AloneNoSession: Story = {
  args: { slugs: ['bruno'], page: ALONE_NEVER },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(
        'Bruno ainda não esteve em nenhuma Sessão.',
      ),
    ).toBeVisible()
  },
}

export const AloneNoSessionAsTheViewer: Story = {
  args: { slugs: ['bruno'], page: ALONE_NEVER, viewer: 'bruno' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByRole('heading', { level: 1 })).toHaveTextContent(
      'Suas estatísticas',
    )
    await expect(
      canvas.getByText('Você ainda não esteve em nenhuma Sessão.'),
    ).toBeVisible()
  },
}

/** One Pessoa alone: no pairs, no Satisfação. */
export const Alone: Story = {
  args: {
    slugs: ['bruno'],
    page: {
      ...TWO,
      people: [TWO.people[0]!],
      stats: { ...TWO.stats, people: ['bruno'], compatibility: [] },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.queryByRole('region', { name: 'Compatibilidade' }),
    ).toBeNull()
    await expect(
      canvas.queryByRole('region', { name: 'Satisfação' }),
    ).toBeNull()
    await expect(
      canvas.getByText(/As Sessões em que Bruno esteve/),
    ).toBeVisible()
  },
}

const [FIRST_CHOSEN, ...OTHER_CHOSEN] = TWO.stats.chosen

/** A film with no title and a reaction left blank are still named. */
export const BlankChosen: Story = {
  args: {
    page: {
      ...TWO,
      stats: {
        ...TWO.stats,
        chosen: [
          {
            ...FIRST_CHOSEN!,
            title: null,
            reactions: [{ person: 'bruno', rating: null, reaction: null }],
          },
          ...OTHER_CHOSEN,
        ],
      },
    },
  },
  play: async ({ canvasElement }) => {
    const row = within(
      within(
        within(canvasElement).getByRole('region', {
          name: 'Filmes escolhidos',
        }),
      ).getAllByRole('listitem')[0]!,
    )
    await expect(
      row.getByRole('link', { name: 'Filme sem título' }),
    ).toBeVisible()
    await expect(row.getByText(/Bruno sem reação/)).toBeVisible()
  },
}

export const Unavailable: Story = {
  args: { page: null },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByRole('alert')).toHaveTextContent(
      /Não deu para ler/,
    )
    await expect(canvas.getByRole('heading', { level: 1 })).toHaveTextContent(
      'Estatísticas de bruno e iara',
    )
  },
}
