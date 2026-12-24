import type { Meta, StoryObj } from '@storybook/react-vite'
import { NominatePage } from '../nominate'
import { GuestFrame } from './guest-frame.fixture'
import { LINK_KEY, LINK_SESSION } from './guest-samples.fixture'
import { onScreen } from './screen.fixture'

// `/participar/indicar`, the Indicação of the link (#506): Iara looks for a
// film to put on tonight's list. Nothing is searched nor sent: the story's
// readers answer at once.

const QUERY = `sessao=${LINK_SESSION}&chave=${LINK_KEY}&presente=iara`

export default {
  title: 'Screens/ParticiparIndicar',
  component: NominatePage,
  ...onScreen(`/participar/indicar?${QUERY}`, 'none'),
  args: {
    link: { session: LINK_SESSION, token: LINK_KEY, person: 'iara' },
    query: '',
    answer: null,
    refusal: null,
    failed: false,
    back: `/participar?${QUERY}`,
    search: async () => null,
    check: async () => ({}),
  },
  render: (args) => (
    <GuestFrame>
      <NominatePage {...args} />
    </GuestFrame>
  ),
} satisfies Meta<typeof NominatePage>

export const Web: StoryObj<typeof NominatePage> = {}
