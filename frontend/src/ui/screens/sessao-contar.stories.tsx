import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, waitFor, within } from 'storybook/test'
import type { FeedbackPage } from '#/platform/sessions'
import { FeedbackScreen } from '../operations'
import { onScreen } from './screen.fixture'
import { OPEN_SESSION } from './session-samples.fixture'
import farol from '../fixture-posters/tt9000101.svg?url'
import milagres from '../fixture-posters/tt9000601.svg?url'

// `/sessoes/$sessao/contar`, Contar como foi (#2958): the Sessão of Bruno and
// Iara as posters, then with a film chosen, corrected, and with a full list.

const COVERS = {
  tt0317248: { id: 'tt0317248', title: 'Cidade de Deus', year: 2002 },
  tt0140888: {
    id: 'tt0140888',
    title: 'Central do Brasil',
    year: 1998,
    poster: milagres,
  },
  tt14961016: {
    id: 'tt14961016',
    title: 'Ainda Estou Aqui',
    year: 2024,
    poster: farol,
  },
}

const PAGE: FeedbackPage = {
  id: OPEN_SESSION.id,
  date: OPEN_SESSION.date,
  request: OPEN_SESSION.request,
  attendees: OPEN_SESSION.attendees,
  recommendation: OPEN_SESSION.recommendation,
  moods: OPEN_SESSION.moods,
  constraints: OPEN_SESSION.constraints,
  additions: [],
  stars: { tt0140888: 2 },
  earlier: [],
  covers: COVERS,
  satisfaction: [
    { person: 'bruno', name: 'Bruno', satisfaction: 0.8, line: null },
    {
      person: 'iara',
      name: 'Iara',
      satisfaction: 0.4,
      line: 'Nas últimas noites, Iara gostou menos (deu 4 de 10 a Bacurau). A escolha puxa para o lado de Iara.',
    },
  ],
  quickLinks: [
    {
      person: 'iara',
      name: 'Iara',
      url: `https://finder.temestudo.cloud/como-foi/${OPEN_SESSION.id}/iara?chave=story`,
    },
  ],
}

export default {
  title: 'Screens/SessaoContar',
  component: FeedbackScreen,
  ...onScreen(`/sessoes/${OPEN_SESSION.id}/contar`),
  args: {
    session: OPEN_SESSION.id,
    page: PAGE,
  },
} satisfies Meta<typeof FeedbackScreen>

/** A tap on the poster folds the list into that film, with the stars under
 * it; Trocar brings the posters back and keeps the Nota. */
export const Web: StoryObj<typeof FeedbackScreen> = {
  play: async ({ canvas, canvasElement, userEvent }) => {
    await expect(
      canvas.queryByRole('button', { name: 'Gravar e fechar a Sessão' }),
    ).toBeNull()
    // Only the posters, until one is chosen (#2982).
    await expect(canvas.getAllByRole('region')).toHaveLength(1)
    await userEvent.click(
      canvas.getByRole('button', { name: /^Central do Brasil/u }),
    )
    const mine = within(canvas.getByRole('group', { name: 'Sua nota' }))
    await userEvent.click(
      mine.getByRole('radio', { name: '4,5 de 5 estrelas' }),
    )
    await expect(
      canvas.getByRole('button', { name: 'Gravar e fechar a Sessão' }),
    ).toBeEnabled()
    await expect(
      canvas.getByRole('region', { name: 'Satisfação' }),
    ).toBeVisible()
    await userEvent.click(canvas.getByRole('button', { name: 'Trocar' }))
    await expect(
      canvas.getByRole('button', { name: /^Central do Brasil/u }),
    ).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(
      canvas.getByRole('button', { name: 'Cidade de Deus' }),
    )
    const data = new FormData(canvasElement.querySelector('form')!)
    await expect([data.get('filme'), data.get('reacao.bruno')]).toEqual([
      'tt0317248',
      'nota:9',
    ])
  },
}

/** Hoje é este was confirmed: the film is there, and the stars come first. */
export const Tonight: StoryObj<typeof FeedbackScreen> = {
  args: { page: { ...PAGE, tonight: 'tt0140888' } },
}

/** Fifteen films, and three that left the list. */
export const FullList: StoryObj<typeof FeedbackScreen> = {
  args: {
    page: {
      ...PAGE,
      recommendation: Array.from({ length: 15 }, (_, i) => ({
        ...PAGE.recommendation[i % 3]!,
        id: `tt90001${10 + i}`,
        position: i + 1,
      })),
      covers: Object.fromEntries(
        Array.from({ length: 15 }, (_, i) => {
          const id = `tt90001${10 + i}`
          return [id, { ...Object.values(COVERS)[i % 3]!, id }]
        }),
      ),
      earlier: PAGE.recommendation,
    },
  },
}

/** "Outro título": the Catálogo search under the two ways out. */
export const Other: StoryObj<typeof FeedbackScreen> = {
  play: async ({ canvas, canvasElement, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Outro título' }))
    // Its Combobox draws its parts on demand (`ds/combobox.tsx`).
    await waitFor(() =>
      expect(canvasElement.querySelectorAll('[role=combobox]')).toHaveLength(1),
    )
  },
}

/** A night told before the stars (#2965): each Nota opens on its stars, and
 * the form still posts the number it had. */
export const Kept: StoryObj<typeof FeedbackScreen> = {
  args: {
    correcting: true,
    film: 'tt0140888',
    draft: {
      bruno: { reaction: 'nota:7', comment: 'Chorei no fim.' },
      iara: { reaction: 'nota:10' },
    },
  },
  play: async ({ canvas, canvasElement }) => {
    const form = canvasElement.querySelector('form')!
    const posted = () => {
      const data = new FormData(form)
      return ['bruno', 'iara'].map((who) => data.get('reacao.' + who))
    }
    await expect(posted()).toEqual(['nota:7', 'nota:10'])
    await expect(
      within(canvas.getByRole('group', { name: 'Sua nota' })).getByRole(
        'radio',
        { name: '3,5 de 5 estrelas' },
      ),
    ).toBeChecked()
    await expect(
      within(canvas.getByRole('group', { name: 'Nota de Iara' })).getByRole(
        'radio',
        { name: '5 de 5 estrelas' },
      ),
    ).toBeChecked()
  },
}
