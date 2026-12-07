// Como o app escolhe (#1000): the screen at the default, with her changes,
// after a save, refused, without the engine, and Meu gosto's link to it.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { ChoiceSettingsLink, ChoiceSettingsScreen } from './choice-settings'
import { CHOICE } from './choice-settings.copy'
import { AT_DEFAULT, CHANGED } from './choice-settings.fixture'

const meta = {
  component: ChoiceSettingsScreen,
  args: { settings: AT_DEFAULT },
} satisfies Meta<typeof ChoiceSettingsScreen>

export default meta

type Story = StoryObj<typeof meta>

export const AtDefault: Story = {
  parameters: { axe: true, tapTargets: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('button', { name: CHOICE.save }),
    ).toBeEnabled()
    await expect(
      canvas.queryByRole('button', { name: CHOICE.reset }),
    ).toBeNull()
  },
}

export const Changed: Story = {
  args: { settings: CHANGED },
  parameters: { axe: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText(CHOICE.changed(5))).toBeVisible()
    await expect(
      canvas.getByRole('button', { name: CHOICE.reset }),
    ).toBeEnabled()
  },
}

export const Saved: Story = { args: { settings: CHANGED, done: 'salvo' } }

export const Refused: Story = {
  args: { settings: CHANGED, refusal: 'invalido' },
}

export const Unavailable: Story = { args: { settings: null } }

export const LinkOnMyTaste: StoryObj<typeof ChoiceSettingsLink> = {
  render: () => <ChoiceSettingsLink />,
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('link', { name: /Como o app escolhe/ }),
    ).toBeVisible()
  },
}
