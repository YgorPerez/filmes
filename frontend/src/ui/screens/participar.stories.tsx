import type { Meta, StoryObj } from '@storybook/react-vite'
import { NominateInvite } from '../nominate'
import { LinkFilms } from '../session-link'
import { GuestFrame } from './guest-frame.fixture'
import { LINK, LINK_KEY, LINK_SESSION } from './guest-samples.fixture'
import { onScreen } from './screen.fixture'

// `/participar`, the Link da Sessão as Iara opens it: tonight's films,
// Votar, and the invitation to indicate one, in the guest's own frame.

const QUERY = `sessao=${LINK_SESSION}&chave=${LINK_KEY}&presente=iara`

export default {
  title: 'Screens/Participar',
  component: LinkFilms,
  ...onScreen(`/participar?${QUERY}`, 'none'),
  args: {
    view: LINK,
    vote: {
      deck: `/participar/votar?${QUERY}`,
      revote: `/participar/votar?${QUERY}&mudar=1`,
    },
    questions: `/participar/perguntas?${QUERY}`,
    invites: {
      nominate: { href: `/participar/indicar?${QUERY}` },
      taste: null,
    },
  },
  render: (args) => (
    <GuestFrame>
      <LinkFilms {...args} />
      <NominateInvite href={`/participar/indicar?${QUERY}`} />
    </GuestFrame>
  ),
} satisfies Meta<typeof LinkFilms>

export const Web: StoryObj<typeof LinkFilms> = {}
