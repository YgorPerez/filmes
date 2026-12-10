// The Retrospectiva of a Casa or a group (#625): a Casa's full year, a
// group's thin one, an empty one, the engine out, a year not offered yet
// (#927), and the links to the years on offer.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { householdYearInReviewPath } from '#/content/paths'
import { ReviewYears } from './group-stats'
import { GroupYearInReviewScreen } from './group-year-in-review'
import {
  CASA_YEAR,
  EMPTY_YEAR,
  GROUP_YEAR,
} from './group-year-in-review.fixture'

const meta = {
  component: GroupYearInReviewScreen,
  parameters: { layout: 'fullscreen', axe: true },
  args: {
    target: { household: 'casa-do-volei' },
    year: 2025,
    page: CASA_YEAR,
  },
} satisfies Meta<typeof GroupYearInReviewScreen>

export default meta

type Story = StoryObj<typeof meta>

/** Tells the film they liked most and the one that divided them. */
const likedAndDivided = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  const region = (name: string) => screen.getByRole('region', { name })
  const liked = within(region('O filme de que mais gostaram'))
  await expect(
    liked.getByRole('link', { name: 'O Farol de Areia' }),
  ).toBeTruthy()
  await expect(
    liked.getByText(
      'média 9,5 de 10 · Bruno 9 de 10 · Iara gostou · 16 ago 2025',
    ),
  ).toBeTruthy()
  const divided = within(region('O filme que mais dividiu'))
  await expect(
    divided
      .getByRole('link', { name: 'Pequenos Milagres' })
      .getAttribute('href'),
  ).toBe('/sessoes/2025-03-08-bruno-iara')
}

/** The Satisfação at the end of the year, the Apostas and the most Trocados. */
const satisfactionBetsAndSwapped = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  const region = (name: string) => screen.getByRole('region', { name })
  const satisfaction = within(region('Satisfação no fim do ano'))
  await expect(satisfaction.getByText('Bruno: 55%')).toBeTruthy()
  await expect(satisfaction.getByText('Iara: 100%')).toBeTruthy()
  await expect(
    satisfaction.getByText(
      'Discordância: 45% entre o mais e o menos satisfeito.',
    ),
  ).toBeTruthy()
  await expect(
    within(region('Apostas')).getByText('50% · 1 acerto, 1 fracasso'),
  ).toBeTruthy()
  await expect(
    within(region('Mais trocados')).getByText('Maré Baixa', {
      ignore: '[aria-hidden="true"]',
    }),
  ).toBeTruthy()
  await expect(
    within(region('Mais trocados')).getAllByText('trocado por Iara')[0],
  ).toBeTruthy()
}

/** A Casa’s year opens with its name, back to the Casa, and the numbers. */
const casaNameAndNumbers = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  await expect(
    screen.getByRole('heading', {
      level: 1,
      name: 'Casa do Vôlei: Retrospectiva de 2025',
    }),
  ).toBeTruthy()
  await expect(
    screen.getByRole('link', { name: 'Casa' }).getAttribute('href'),
  ).toBe('/casas/casa-do-volei')
  for (const [label, value] of [
    ['Sessões', '4'],
    ['contadas', '3'],
    ['filmes escolhidos', '3'],
  ])
    await expect(screen.getByText(label).previousSibling?.textContent).toBe(
      value,
    )
}

/** A group’s year names them and goes back to their Estatísticas. */
const groupYear = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  await expect(
    screen.getByRole('heading', {
      level: 1,
      name: 'Retrospectiva de 2025 de Bruno e Iara',
    }),
  ).toBeTruthy()
  await expect(
    screen
      .getByRole('link', { name: 'Estatísticas do grupo' })
      .getAttribute('href'),
  ).toBe('/estatisticas/grupo?p=bruno,iara')
  await expect(
    screen.queryByRole('region', { name: 'O filme de que mais gostaram' }),
  ).toBeNull()
  await expect(
    screen.queryByRole('region', { name: 'Satisfação no fim do ano' }),
  ).toBeNull()
}

export const HouseholdYear: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await casaNameAndNumbers(canvasElement)
    await likedAndDivided(canvasElement)
    await satisfactionBetsAndSwapped(canvasElement)
    const divided = within(
      canvas.getByRole('region', { name: 'O filme que mais dividiu' }),
    )
    await expect(
      divided.getByRole('link', { name: 'Pequenos Milagres' }),
    ).toBeVisible()
  },
}

export const GroupYear: Story = {
  args: { target: { people: ['bruno', 'iara'] }, page: GROUP_YEAR },
  play: ({ canvasElement }) => groupYear(canvasElement),
}

export const Empty: Story = {
  args: { page: EMPTY_YEAR },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(
        'Nenhuma Sessão saiu desta Casa em 2025.',
      ),
    ).toBeVisible()
  },
}

export const Unavailable: Story = {
  args: { target: { people: ['bruno', 'iara'] }, page: null },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(
        'Não deu para ler a Retrospectiva agora. Tente de novo daqui a pouco.',
      ),
    ).toBeVisible()
  },
}

export const NotOfferedYet: Story = {
  args: {
    year: 2026,
    page: {
      soon: true,
      household: 'Casa do Vôlei',
      people: [{ slug: 'bruno', name: 'Bruno' }],
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('heading', { name: 'Ainda pouco em 2026' }),
    ).toBeVisible()
  },
}

export const Years: Story = {
  render: () => (
    <ReviewYears
      years={[2026, 2025]}
      pathOf={(year) => householdYearInReviewPath('casa-do-volei', year)}
    />
  ),
  play: async ({ canvasElement }) => {
    const nav = within(
      within(canvasElement).getByRole('navigation', { name: 'Retrospectivas' }),
    )
    await expect(
      nav
        .getAllByRole('link')
        .map((a) => [a.textContent, a.getAttribute('href')]),
    ).toEqual([
      ['Retrospectiva de 2026', '/casas/casa-do-volei/retrospectiva/2026'],
      ['Retrospectiva de 2025', '/casas/casa-do-volei/retrospectiva/2025'],
    ])
  },
}

/** No year on offer: nothing at all. */
export const NoYears: Story = {
  render: () => <ReviewYears years={[]} pathOf={(year) => `/x/${year}`} />,
  play: async ({ canvasElement }) => {
    await expect(canvasElement.textContent).toBe('')
  },
}
