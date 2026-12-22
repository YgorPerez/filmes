import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, waitFor } from 'storybook/test'
import { FeedbackScreen } from '../operations'
import { onScreen } from './screen.fixture'
import { OPEN_SESSION } from './session-samples.fixture'

// `/sessoes/$sessao/contar`, Contar como foi: tonight's Sessão of Bruno and
// Iara, with what they picked on the Cartaz and Iara's Como foi link.

export default {
  title: 'Screens/SessaoContar',
  component: FeedbackScreen,
  ...onScreen(`/sessoes/${OPEN_SESSION.id}/contar`),
  args: {
    session: OPEN_SESSION.id,
    page: {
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
      tonight: 'tt0140888',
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
    },
  },
} satisfies Meta<typeof FeedbackScreen>

export const Web: StoryObj<typeof FeedbackScreen> = {
  // Its Combobox draws its parts on demand (`ds/combobox.tsx`): the story
  // ends once they are in (hidden ones too), or they arrive while the next story draws.
  play: async ({ canvasElement }) => {
    await waitFor(() =>
      expect(canvasElement.querySelectorAll('[role=combobox]')).toHaveLength(1),
    )
  },
}
