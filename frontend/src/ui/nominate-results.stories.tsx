// The films of an Indicação's search (#1077), the rows the Cartaz's sheet
// and the Link da Sessão share: each film with its Indicar, and the ones
// the check refused with why, their Indicar off.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, within } from 'storybook/test'
import { NominateButton, NominateResults } from './nominate-results'
import { SEARCH_ANSWER } from './search-results.fixture'

const films = 'found' in SEARCH_ANSWER ? SEARCH_ANSWER.found.films : []

const meta = {
  component: NominateResults,
  args: {
    answer: SEARCH_ANSWER,
    refusals: {},
    action: (film, wontEnter) => (
      <NominateButton
        film={film}
        busy={null}
        wontEnter={wontEnter}
        onNominate={fn()}
      />
    ),
  },
} satisfies Meta<typeof NominateResults>

export default meta

type Story = StoryObj<typeof meta>

export const AllEnter: Story = {}

/** A Veto by its target and a film someone saw. */
export const SomeWontEnter: Story = {
  args: {
    refusals: Object.fromEntries(
      films
        .slice(0, 2)
        .map((film, index) => [
          film.id,
          index === 0 ? 'Veto de Simigu a animação' : 'Teo já viu',
        ]),
    ),
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByText('Não entra: Veto de Simigu a animação'),
    ).toBeVisible()
    await expect(
      page.getAllByRole('button', { name: /^Indicar / })[0],
    ).toBeDisabled()
  },
}

export const NothingFound: Story = {
  args: {
    answer: {
      query: 'zzz',
      found: {
        query: 'zzz',
        films: [],
        people: [],
        genres: [],
        series: [],
        shows: [],
      },
    },
  },
}

export const Short: Story = {
  args: { answer: { query: 'c', refused: 'curta' } },
}
