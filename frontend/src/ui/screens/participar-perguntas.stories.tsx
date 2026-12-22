import type { Meta, StoryObj } from '@storybook/react-vite'
import { PairwiseQuestion } from '../nominate'
import { GuestFrame } from './guest-frame.fixture'
import { LINK_KEY, LINK_SESSION } from './guest-samples.fixture'
import { onScreen } from './screen.fixture'

// `/participar/perguntas`, the Perguntas par a par of the link (#181): which
// of two films Iara would rather see, the second of three.

const QUERY = `sessao=${LINK_SESSION}&chave=${LINK_KEY}&presente=iara`

export default {
  title: 'Screens/ParticiparPerguntas',
  component: PairwiseQuestion,
  ...onScreen(`/participar/perguntas?${QUERY}`, 'none'),
  args: {
    page: {
      answered: 1,
      total: 3,
      pair: [
        { id: 'tt0317248', title: 'Cidade de Deus', year: 2002, poster: null },
        {
          id: 'tt0140888',
          title: 'Central do Brasil',
          year: 1998,
          poster: null,
        },
      ],
    },
    link: { session: LINK_SESSION, token: LINK_KEY, person: 'iara' },
    back: `/participar?${QUERY}`,
    owner: 'Bruno',
    dona: false,
  },
  render: (args) => (
    <GuestFrame>
      <PairwiseQuestion {...args} />
    </GuestFrame>
  ),
} satisfies Meta<typeof PairwiseQuestion>

export const Web: StoryObj<typeof PairwiseQuestion> = {}
