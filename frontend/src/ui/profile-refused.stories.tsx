import type { Meta, StoryObj } from '@storybook/react-vite'
import {
  BORROWED_PROFILE,
  CHILD_LIMIT,
  OTHER_PROFILE,
} from '#/content/profile-reasons'
import { onScreen } from './screens/screen.fixture'
import ProfileRefused, { RefusedPage } from './profile-refused'

// What the profile in use does not open (#3677), as the page in its place and as the line over the page she was on.

export default {
  title: 'Outside/Profile refused',
  component: RefusedPage,
  ...onScreen('/voce'),
  args: { reason: BORROWED_PROFILE, name: 'Teo' },
} satisfies Meta<typeof RefusedPage>

type Story = StoryObj<typeof RefusedPage>

export const OwnSignIn: Story = {}
/** On a browser that entered with the Casa's password (#3679). */
export const OwnSignInOnCasaBrowser: Story = {
  args: { signIn: '/entrar' },
}
export const OverTheLimit: Story = { args: { reason: CHILD_LIMIT } }
export const AnotherProfile: Story = { args: { reason: OTHER_PROFILE } }

export const NothingWritten: Story = {
  render: () => <ProfileRefused line={{ reason: OTHER_PROFILE }} />,
}
export const OwnSignInLine: Story = {
  render: () => <ProfileRefused line={{ reason: BORROWED_PROFILE }} />,
}
