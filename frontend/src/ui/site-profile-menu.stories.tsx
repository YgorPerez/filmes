import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { onScreen } from './screens/screen.fixture'
import { SiteProfileMenu } from './site-profile-menu'

// The face in the bar of every page of a Casa's browser, whose pages are of who chooses.

const face = (person: string, name: string, color: number) => ({
  person,
  name,
  avatar: { initial: name[0]!, color },
})

export default {
  title: 'Screens/RostoDaBarra',
  component: SiteProfileMenu,
  ...onScreen('/diario', 'none'),
  args: { owner: { person: 'iara', name: 'Iara', casa: '/perfis' } },
} satisfies Meta<typeof SiteProfileMenu>

type Story = StoryObj<typeof SiteProfileMenu>

const named = (canvasElement: HTMLElement, name: string) =>
  expect(within(canvasElement).getByRole('button', { name })).toBeVisible()

export const Alone: Story = {
  play: async ({ canvasElement }) =>
    named(canvasElement, 'Perfil de Iara, trocar perfil'),
}

/** All of the group, though the pages are Iara's (#3671). */
export const Group: Story = {
  args: {
    owner: {
      person: 'iara',
      name: 'Iara',
      casa: '/perfis',
      group: [face('bruno', 'Bruno', 1), face('iara', 'Iara', 2)],
    },
  },
  play: async ({ canvasElement }) =>
    named(canvasElement, 'Perfil de Bruno e Iara, trocar perfil'),
}
