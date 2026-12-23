import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { HistoryScreen } from '../history'
import { onScreen } from './screen.fixture'
import { HISTORY } from './social-samples.fixture'

// `/historico`, Bruno's Histórico (#1743): every watch, newest first, from
// the app, his Letterboxd and a Sessão.

export default {
  title: 'Screens/Historico',
  component: HistoryScreen,
  ...onScreen('/historico'),
  args: {
    history: {
      items: HISTORY.map((watch) => ({ ...watch, editable: true })),
      counts: { films: 48, viewings: 69, shows: 3 },
      more: false,
    },
  },
} satisfies Meta<typeof HistoryScreen>

export const Web: StoryObj<typeof HistoryScreen> = {}

/** Apagar opened: the question takes the width under the two, which keep
 * their one row. */
export const Removing: StoryObj<typeof HistoryScreen> = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const button = async (name: string) =>
      (await canvas.findAllByRole('button', { name }))[0]!
    const top = (node: Element) => node.getBoundingClientRect().top
    await userEvent.click(await button('Apagar'))
    await canvas.findByRole('button', { name: 'Sim, apagar' })
    await expect(top(await button('Apagar'))).toBe(top(await button('Editar')))
  },
}
