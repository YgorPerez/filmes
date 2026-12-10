// The Indicação of the Link da Sessão (#506): the search with its films,
// the films the check marked (#1077), the refusal the engine sent back,
// a search with nothing found, and the invitation on the link's film
// list.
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
    check: async () => ({}),
    search: async () => FOUND,
    send: async () => ({ refused: 'Cais 3: Iara já viu' }),
    go: () => undefined,
  },
} satisfies Meta<typeof NominatePage>

export default meta

type Story = StoryObj<typeof meta>

/** The search's films, each with its Indicar (#1077: the same rows as
 * the Cartaz's sheet). */
export const Found: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      await page.findByRole('button', { name: 'Indicar Cais 3' }),
    ).toBeEnabled()
  },
}

/** The check marked a film: why it would not enter, and no Indicar. The
 * route checks the page's first answer on the server. */
export const Marked: Story = {
  args: {
    refusals: { tt9000301: 'Veto de Simigu a animação' },
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      await page.findByText('Não entra: Veto de Simigu a animação'),
    ).toBeVisible()
    await expect(
      page.getByRole('button', { name: 'Indicar Cais 3' }),
    ).toBeDisabled()
  },
}

/** Indicar answered with a refusal: it stays on the page. */
export const RefusedOnThePage: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await userEvent.click(
      await page.findByRole('button', { name: 'Indicar Cais 3' }),
    )
    await expect(await page.findByRole('alert')).toHaveTextContent(
      'Não deu para indicar Cais 3: Iara já viu.',
    )
  },
}

/** The film did not pass: the reason the engine gave. */
export const Refused: Story = {
  args: {
    answer: null,
    refusal: 'Cais 3: Veto de Iara a terror',
  },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('alert')).toHaveTextContent(
      'Cais 3: Veto de Iara a terror',
    )
  },
}

/** Her own Indicação in the search (#1357): its button says "Indicado
 * por você", off, even when the check of the search does not know it. */
export const AlreadyNominated: Story = {
  args: { yours: 'tt9000301' },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      await page.findByRole('button', { name: 'Indicado por você' }),
    ).toBeDisabled()
    await expect(
      page.queryByRole('button', { name: 'Indicar Cais 3' }),
    ).not.toBeInTheDocument()
    await expect(
      page.getByRole('button', { name: 'Indicar Cais do Norte' }),
    ).toBeEnabled()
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

/** Once her Indicação is in (#1298): the invitation says it and offers to
 * swap it, not a second Indicar. */
export const InviteAfterHers: Story = {
  render: () => (
    <NominateInvite href="/participar/indicar?sessao=x" yours="Cais 2" />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText(/Você indicou Cais 2/)).toBeVisible()
    await expect(
      canvas.getByRole('link', { name: 'Trocar a indicação' }),
    ).toBeVisible()
  },
}
