// The Ficha técnica (#561), by props: everything known, the compact form
// of the Cartaz's card, a cast with no photos, nothing known (nothing
// shows) and names long enough to wrap. Each story runs on phone and on
// desktop.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { FilmDetails } from './film-details'
import { FILM_DETAILS } from './film-details.copy'
import { EMPTY_DETAILS, FULL_DETAILS } from './film-details.fixture'

const meta = {
  component: FilmDetails,
  // Each link and button a finger can hit (#922).
  parameters: { tapTargets: true },
  decorators: [
    (Story) => (
      <div className="max-w-[640px] bg-surface p-2xl">
        <Story />
      </div>
    ),
  ],
  args: { details: FULL_DETAILS, density: 'full' },
} satisfies Meta<typeof FilmDetails>

export default meta

type Story = StoryObj<typeof meta>

export const Full: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('heading', { name: FILM_DETAILS.heading }),
    ).toBeVisible()
    await expect(
      page.getAllByRole('link', { name: 'Helena Prado' })[0],
    ).toBeVisible()
    await expect(
      page.getByRole('img', { name: 'Classificação indicativa: 14 anos' }),
    ).toBeVisible()
  },
}

export const Compact: Story = {
  args: { density: 'compact' },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByText(
        'Brasil, França · português brasileiro · Ana Ribeira, Bruno Seixas, Celso Duna',
      ),
    ).toBeVisible()
    await userEvent.click(page.getByText(FILM_DETAILS.heading))
    await expect(page.getByText(FILM_DETAILS.crew.director)).toBeVisible()
  },
}

export const NoPhotos: Story = {
  args: {
    details: {
      ...FULL_DETAILS,
      cast: FULL_DETAILS.cast.map((member) => ({ ...member, photo: null })),
    },
  },
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelector('img[src]')).toBeNull()
  },
}

export const NothingKnown: Story = {
  args: { details: EMPTY_DETAILS },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).queryByRole('heading', {
        name: FILM_DETAILS.heading,
      }),
    ).toBeNull()
  },
}

export const NothingKnownCompact: Story = {
  args: { details: EMPTY_DETAILS, density: 'compact' },
}

const LONG = 'Maria Aparecida dos Santos Albuquerque de Vasconcelos Bragança'

export const LongNames: Story = {
  args: {
    details: {
      ...FULL_DETAILS,
      countries: [
        { id: 'Q30', name: 'Estados Unidos da América' },
        { id: 'Q145', name: 'Reino Unido da Grã-Bretanha e Irlanda do Norte' },
      ],
      crew: { ...FULL_DETAILS.crew, director: [{ id: 'Q900030', name: LONG }] },
      cast: [
        { id: 'Q900031', name: LONG, photo: null, character: LONG },
        ...FULL_DETAILS.cast,
      ],
      distributors: [
        { id: 'Q900032', name: 'Companhia Cinematográfica Internacional' },
      ],
    },
  },
  play: async ({ canvasElement }) => {
    // Nothing pushes the page sideways: only the cast's row scrolls.
    await expect(canvasElement.scrollWidth).toBeLessThanOrEqual(
      canvasElement.clientWidth,
    )
  },
}

export const LongNamesCompact: Story = {
  args: { ...LongNames.args, density: 'compact' },
}
