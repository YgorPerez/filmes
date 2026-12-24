import type { Meta, StoryObj } from '@storybook/react-vite'
import { NominateInvite } from '../nominate'
import {
  JoinCodeForm,
  LinkFilms,
  LinkPicker,
  LinkUnavailable,
} from '../session-link'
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

/** The link before she says who she is. */
export const WhoAreYou: StoryObj = {
  render: () => (
    <GuestFrame picked={false}>
      <LinkPicker view={LINK} hrefFor={() => `/participar?${QUERY}`} />
    </GuestFrame>
  ),
}

/** `/participar` with no link: the code from under the Cartaz's QR. */
export const Code: StoryObj = {
  render: () => (
    <GuestFrame picked={false}>
      <JoinCodeForm page />
    </GuestFrame>
  ),
}

/** The link of a Session that closed. */
export const Closed: StoryObj = {
  render: () => (
    <GuestFrame picked={false}>
      <LinkUnavailable closed={{ chosen: 'Central do Brasil' }} />
      <JoinCodeForm />
    </GuestFrame>
  ),
}
