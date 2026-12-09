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

/** Lists every field it knows, the crew by role. */
const everyField = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  const row = (label: string) =>
    screen.getByText(label, { selector: 'dt' })
      .nextElementSibling as HTMLElement
  await expect(row(FILM_DETAILS.runtime).textContent).toBe('1h44')
  await expect(row(FILM_DETAILS.countries[1]).textContent).toBe(
    'Brasil, França',
  )
  await expect(row(FILM_DETAILS.languages[0]).textContent).toBe(
    'português brasileiro',
  )
  await expect(row(FILM_DETAILS.crew.writer).textContent).toBe(
    'Helena Prado, Tomás Lira',
  )
  await expect(row(FILM_DETAILS.crew.music).textContent).toBe('Joana Vento')
  await expect(row(FILM_DETAILS.studios[0]).textContent).toBe('Estúdio Farol')
  await expect(row(FILM_DETAILS.distributors[0]).textContent).toBe(
    'Distribuidora Areia',
  )
  await expect(screen.getByText('melancólico')).toBeTruthy()
  await expect(
    screen.getByRole('img', { name: 'Classificação indicativa: 14 anos' }),
  ).toBeTruthy()
}

/** Links each person to her page, and nothing else. */
const peopleLinked = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  const row = (label: string) =>
    screen.getByText(label, { selector: 'dt' })
      .nextElementSibling as HTMLElement
  await expect(
    within(row(FILM_DETAILS.crew.director))
      .getByRole('link', { name: 'Helena Prado' })
      .getAttribute('href'),
  ).toBe('/nome/Q900010')
  await expect(
    within(row(FILM_DETAILS.countries[1])).queryByRole('link'),
  ).toBeNull()
  const cast = screen.getByRole('list', { name: FILM_DETAILS.cast })
  await expect(
    within(cast)
      .getByRole('link', { name: /Ana Ribeira/ })
      .getAttribute('href'),
  ).toBe('/nome/Q900020')
}

/** Shows the photo, or the initials, and the character. */
const photoOrInitials = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  const items = within(
    screen.getByRole('list', { name: FILM_DETAILS.cast }),
  ).getAllByRole('listitem')
  await expect(items).toHaveLength(4)
  await expect(items[0]!.querySelector('img')).toBeTruthy()
  await expect(items[0]!.textContent).toContain('Clara')
  await expect(items[1]!.querySelector('img')).toBeNull()
  await expect(items[1]!.textContent).toContain('BS')
  await expect(items[1]!.textContent).toContain('Pedro')
}

export const Full: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await everyField(canvasElement)
    await peopleLinked(canvasElement)
    await photoOrInitials(canvasElement)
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
    // The rest sits behind the "Ficha técnica" fold.
    const fold = canvasElement.querySelector('details')!
    await expect(fold.querySelector('summary')!.textContent).toBe(
      FILM_DETAILS.heading,
    )
    await expect(within(fold).queryByText(FILM_DETAILS.runtime)).toBeNull()
    await expect(within(fold).queryByText(FILM_DETAILS.countries[1])).toBeNull()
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
    await expect(canvasElement.textContent).toBe('')
  },
}

const ONLY_COUNTRIES = { ...EMPTY_DETAILS, countries: FULL_DETAILS.countries }

/** What is not known is hidden, never "desconhecido". */
export const OnlyCountries: Story = {
  args: { details: ONLY_COUNTRIES },
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelectorAll('dt')).toHaveLength(1)
    await expect(canvasElement.textContent).not.toMatch(/desconhecid/i)
    await expect(
      within(canvasElement).queryByRole('list', { name: FILM_DETAILS.cast }),
    ).toBeNull()
  },
}

/** No fold when the line says all. */
export const OnlyCountriesCompact: Story = {
  args: { details: ONLY_COUNTRIES, density: 'compact' },
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelector('details')).toBeNull()
    await expect(canvasElement.textContent).toBe('Brasil, França')
  },
}

/** One country takes the singular label. */
export const OneCountry: Story = {
  args: {
    details: { ...EMPTY_DETAILS, countries: [FULL_DETAILS.countries[0]!] },
  },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(FILM_DETAILS.countries[0], {
        selector: 'dt',
      }).nextElementSibling,
    ).toHaveTextContent('Brasil')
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
