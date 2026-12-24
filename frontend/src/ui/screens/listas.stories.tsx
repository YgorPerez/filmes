import type { Meta, StoryObj } from '@storybook/react-vite'
import { MyListsScreen } from '../film-list'
import { POSTERS } from './social-samples.fixture'
import { onScreen, STORY_OWNER } from './screen.fixture'
import { expect, userEvent, within } from 'storybook/test'
import { MY_LISTS } from './social-samples.fixture'

// `/listas`, Bruno's Listas (#596, #2986): each a card with its first
// posters, and the form of a new one behind the +.

export default {
  title: 'Screens/Listas',
  component: MyListsScreen,
  ...onScreen('/listas'),
  args: {
    person: STORY_OWNER.person,
    lists: { lists: MY_LISTS, covers: POSTERS },
  },
} satisfies Meta<typeof MyListsScreen>

type Story = StoryObj<typeof MyListsScreen>

/** No form shows until + is pressed. */
export const Web: Story = {
  play: async ({ canvas }) => {
    await expect(
      canvas.getByRole('link', { name: /^Para ver com a Iara/ }),
    ).toBeVisible()
    await expect(canvas.queryByRole('textbox')).toBeNull()
  },
}

/** One message and one action. */
export const Empty: Story = {
  args: { lists: { lists: [], covers: {} } },
  play: async ({ canvas }) => {
    await canvas.findByRole('heading', { name: 'Nenhuma Lista ainda' })
    await expect(
      within(canvas.getByRole('main')).getAllByRole('button'),
    ).toHaveLength(1)
  },
}

/** The + opens the form in a sheet, on its field; it asks for a title. */
export const Creating: Story = {
  play: async ({ canvas, canvasElement }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Nova Lista' }))
    const sheet = within(
      await within(canvasElement.ownerDocument.body).findByRole('dialog', {
        name: 'Nova Lista',
      }),
    )
    const title = await sheet.findByRole('textbox', { name: 'Título' })
    await expect(title).toHaveFocus()
    await userEvent.click(sheet.getByRole('button', { name: 'Criar Lista' }))
    await expect(title).toHaveAccessibleDescription(/Dê um título à Lista/)
  },
}
