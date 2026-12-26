import type { Meta, StoryObj } from '@storybook/react-vite'
import {
  BORROWED_PROFILE,
  CHILD_LIMIT,
  CHOOSE_PROFILE,
  OTHER_PROFILE,
} from '#/content/required'
import { RefusedLine, RefusedPage } from './profile-refused'

// What the profile in use does not open (#3677), as the page in its place and as the line over the page she was on.

export default {
  title: 'Outside/Profile refused',
  component: RefusedPage,
  parameters: { layout: 'fullscreen' },
  args: { reason: BORROWED_PROFILE, name: 'Teo' },
} satisfies Meta<typeof RefusedPage>

type Story = StoryObj<typeof RefusedPage>

export const OwnSignIn: Story = {}
export const OverTheLimit: Story = { args: { reason: CHILD_LIMIT } }
export const AnotherProfile: Story = { args: { reason: OTHER_PROFILE } }
export const Closed: Story = { args: { reason: CHOOSE_PROFILE } }

export const NothingWritten: StoryObj<typeof RefusedLine> = {
  render: () => <RefusedLine reason={OTHER_PROFILE} />,
}
export const OwnSignInLine: StoryObj<typeof RefusedLine> = {
  render: () => <RefusedLine reason={BORROWED_PROFILE} />,
}
