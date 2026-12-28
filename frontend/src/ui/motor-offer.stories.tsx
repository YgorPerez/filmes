import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, within } from 'storybook/test'
import { Button } from './ds/button'
import { light } from './ds/theme-decorators'
import { MotorCard } from './motor-offer'

// The Motor do filmes on a computer without it (#4919): under the first title, and in the open under one that only plays
// with it, from the download to the moment it answers.

const windows = [{ label: 'Baixar para Windows', href: '#windows' }]
const linux = [
  { label: 'Baixar para Linux', href: '#linux' },
  { label: 'Linux ARM', href: '#arm' },
]

const meta = {
  title: 'Finder/Motor offer',
  component: MotorCard,
  decorators: [light],
  args: {
    installers: windows,
    install: { stage: 'idle', begin: fn() },
  },
} satisfies Meta<typeof MotorCard>
export default meta
type Story = StoryObj<typeof meta>

export const FirstTitle: Story = {
  args: { children: <Button variant="quiet">Agora não</Button> },
  play: async ({ canvasElement, args }) => {
    const card = within(
      within(canvasElement).getByRole('region', { name: 'Motor do filmes' }),
    )
    // By the keyboard: the policy, the download, then the no.
    await userEvent.tab()
    await expect(card.getByRole('link', { name: /privacidade/ })).toHaveFocus()
    await userEvent.tab()
    await expect(
      card.getByRole('link', { name: 'Baixar para Windows' }),
    ).toHaveFocus()
    await userEvent.keyboard('{Enter}')
    await expect(args.install.begin).toHaveBeenCalledOnce()
    await userEvent.tab()
    await expect(card.getByRole('button', { name: 'Agora não' })).toHaveFocus()
  },
}

export const OnlyWay: Story = { args: { installers: linux, starts: true } }

export const Waiting: Story = {
  args: { install: { stage: 'waiting', begin: fn() }, starts: true },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('status')).toHaveTextContent(
      'este título começa sozinho',
    )
  },
}

export const Late: Story = {
  args: { install: { stage: 'late', begin: fn() }, starts: true },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('status')).toHaveTextContent(
      'ainda não respondeu',
    )
  },
}

export const Here: Story = {
  args: { install: { stage: 'here', begin: fn() } },
}
