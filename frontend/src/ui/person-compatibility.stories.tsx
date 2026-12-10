// The Compatibilidade on the Pessoa page: Bruno with Iara and Quim, and a
// Pessoa no one shares enough films with yet.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { CompatibilitySection } from './person-compatibility'
import { COMPATIBILITY } from './person-compatibility.copy'
import { BRUNO_COMPATIBILITY } from './person-compatibility.fixture'

const meta = {
  component: CompatibilitySection,
  parameters: { layout: 'padded' },
  args: { name: 'Bruno', viewer: 'bruno', compatibility: BRUNO_COMPATIBILITY },
} satisfies Meta<typeof CompatibilitySection>

export default meta

type Story = StoryObj<typeof meta>

export const WithOthers: Story = {
  play: async ({ canvasElement, userEvent }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByRole('link', { name: 'Quim' })).toBeVisible()
    await expect(canvas.getByText('Barulho (2013)')).not.toBeVisible()
    const quim = within(
      canvas.getByRole('link', { name: 'Quim' }).closest('li')!,
    )
    // Her films are folded under her line (#1364).
    await userEvent.click(quim.getByText(COMPATIBILITY.films))
    await expect(canvas.getByText('Barulho (2013)')).toBeVisible()
    // Her own page speaks to her: "você", not her name (#972).
    await expect(canvas.getByText(COMPATIBILITY.lead(null))).toBeVisible()
    await expect(canvas.getByText('Você 10 · Quim 4')).toBeVisible()
    await expect(canvas.queryByText(/Bruno 10/u)).toBeNull()
  },
}

const films = (heading: HTMLElement) =>
  within(heading.nextElementSibling as HTMLElement)
    .getAllByRole('listitem')
    .map((li) => li.textContent)

/** Another Dono looks: each Pessoa, her agreement and the films. */
export const SeenByAnother: Story = {
  args: { viewer: 'iara' },
  play: async ({ canvasElement, userEvent }) => {
    const section = within(
      within(canvasElement).getByRole('region', { name: COMPATIBILITY.title }),
    )
    const row = (name: string) =>
      within(section.getByRole('link', { name }).closest('li')!)
    const [iara, quim] = [row('Você'), row('Quim')]
    // Iara is the Dono logged in: "Você", her link Meu gosto (#1299).
    await expect(iara.getByRole('link', { name: 'Você' })).toHaveAttribute(
      'href',
      '/meu-gosto',
    )
    await expect(
      iara.getByText('61% de acordo · 2 filmes em comum'),
    ).toBeVisible()
    await expect(quim.getByRole('link', { name: 'Quim' })).toHaveAttribute(
      'href',
      '/pessoas/quim',
    )
    await expect(
      quim.getByText('47% de acordo · 4 filmes em comum'),
    ).toBeVisible()
    // The two side by side (#622), from her page to the other's.
    await expect(
      quim.getByRole('link', { name: 'Comparar com Quim' }),
    ).toHaveAttribute('href', '/pessoas/bruno/comparar/quim')
    // Her films are folded under her line (#1364).
    await userEvent.click(quim.getByText(COMPATIBILITY.films))
    await expect(
      films(quim.getByRole('heading', { name: COMPATIBILITY.agree })),
    ).toEqual([
      'Ponte Aérea (2016)Bruno 9 · Quim 10',
      'Maré Baixa (2015)Bruno 9 · Quim 7',
    ])
    await expect(
      films(quim.getByRole('heading', { name: COMPATIBILITY.diverge })),
    ).toEqual([
      'Barulho (2013)Bruno 2 · Quim 9',
      'Fronteira (2008)Bruno 10 · Quim 4',
    ])
  },
}

export const NoOneYet: Story = {
  args: {
    name: 'Teo',
    compatibility: { person: 'teo', minShared: 10, others: [] },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText(COMPATIBILITY.none('Teo', 10))).toBeVisible()
    await expect(canvas.queryByRole('listitem')).toBeNull()
  },
}

/** Her own page, Meu gosto: "você" in place of her name (#972). */
export const NoOneYetOnHerOwnPage: Story = {
  args: {
    name: 'Nina Souza',
    viewer: 'nina',
    compatibility: { person: 'nina', minShared: 10, others: [] },
  },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(
        'A compatibilidade aparece quando alguém der nota a 10 filmes que você também avaliou.',
      ),
    ).toBeVisible()
  },
}
