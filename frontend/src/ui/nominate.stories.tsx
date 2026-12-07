// The Indicação of the Link da Sessão (#506): the search with its films,
// the refusal the engine sent back, a search with nothing found, and the
// invitation on the link's film list.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { NominateInvite, NominatePage, NominateRefusal } from './nominate'

const LINK = { session: '2026-11-20-iara', token: 'k', person: 'teo' }

const FOUND = {
  query: 'cais',
  found: {
    query: 'cais',
    films: [
      {
        id: 'tt9000301',
        title: 'Cais 3',
        year: 2019,
        votes: 4000,
        rating: 7.4,
        directors: ['Rui Prado'],
        brTitle: null,
        originalTitle: null,
        exact: false,
      },
      {
        id: 'tt9000302',
        title: 'Cais do Norte',
        year: null,
        votes: 1200,
        rating: 7.1,
        directors: [],
        brTitle: null,
        originalTitle: null,
        exact: false,
      },
    ],
    people: [],
    genres: [],
    series: [],
    shows: [],
  },
}

const meta = {
  component: NominatePage,
  args: {
    link: LINK,
    query: 'cais',
    answer: FOUND,
    refusal: null,
    failed: false,
    back: '/participar?sessao=2026-11-20-iara&chave=k&presente=teo',
  },
} satisfies Meta<typeof NominatePage>

export default meta

type Story = StoryObj<typeof meta>

/** The search's films in the Catálogo combobox (#924); the one picked
 * has its Indicar. */
export const Found: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await userEvent.click(page.getByRole('option', { name: /^Cais 3/ }))
    await expect(
      page.getByRole('button', { name: 'Indicar Cais 3' }),
    ).toBeVisible()
  },
}

/** The film did not pass: the reason the engine gave. */
export const Refused: Story = {
  args: {
    answer: null,
    refusal: 'Cais 3 tem o Veto de Iara (nada de terror)',
  },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('alert')).toHaveTextContent(
      'Cais 3 tem o Veto de Iara',
    )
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

export const Failed: Story = { args: { answer: null, failed: true } }

export const RefusalAlone: Story = {
  render: () => <NominateRefusal reason="Cais 3: fora do Catálogo" />,
}

export const Invite: Story = {
  render: () => <NominateInvite href="/participar/indicar?sessao=x" />,
}
