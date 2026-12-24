import { NOTICES } from 'virtual:third-party-notices'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { CreditsShell } from '../credits-shell'
import { ThirdPartyNotices } from '../third-party-notices'
import { onScreen, STORY_OWNER } from './screen.fixture'

// `/creditos/bibliotecas`, the optional media libraries' notices (#2591), in
// the credits' shell.

export default {
  title: 'Screens/CreditosBibliotecas',
  component: ThirdPartyNotices,
  ...onScreen('/creditos/bibliotecas', 'none'),
  args: { notices: NOTICES },
  render: (args) => (
    <CreditsShell owner={STORY_OWNER}>
      <ThirdPartyNotices {...args} />
    </CreditsShell>
  ),
} satisfies Meta<typeof ThirdPartyNotices>

export const Web: StoryObj<typeof ThirdPartyNotices> = {}
