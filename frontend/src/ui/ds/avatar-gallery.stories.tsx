import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { AvatarGallery } from './avatar-gallery'
import { Avatar } from './avatar'

const iara = { name: 'Iara', initial: 'I', color: 2 }

const meta = {
  title: 'Design system/AvatarGallery',
  component: AvatarGallery,
  parameters: { axe: true, tapTargets: true },
  args: { person: iara },
} satisfies Meta<typeof AvatarGallery>

export default meta
type Story = StoryObj<typeof meta>

// Without an Avatar, her initial is the one checked; a tap checks a Bicho.
export const Initial: Story = {
  render: (args) => (
    <form aria-label="Avatar">
      <AvatarGallery {...args} />
    </form>
  ),
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('radio', { name: 'Só a inicial' }),
    ).toBeChecked()
    await expect(page.getByRole('group', { name: 'Bichos' })).toBeVisible()
    await expect(page.getByRole('group', { name: 'Retratos' })).toBeVisible()
    await userEvent.click(page.getByRole('radio', { name: 'Raposa' }))
    await expect(page.getByRole('radio', { name: 'Raposa' })).toBeChecked()
  },
}

// Her Amber is checked; the picker's face and the menu's show it too.
export const Chosen: Story = {
  args: { current: 'anime/amber' },
  render: (args) => (
    <form aria-label="Avatar" className="flex flex-col gap-4">
      <div className="flex items-center gap-4">
        <Avatar large person={{ ...iara, id: 'anime/amber' }} />
        <Avatar person={{ ...iara, id: 'anime/amber' }} />
        <Avatar large person={{ ...iara, id: 'removido' }} />
      </div>
      <AvatarGallery {...args} />
    </form>
  ),
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.getByRole('radio', { name: 'Amber' })).toBeChecked()
  },
}
