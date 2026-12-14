// The watch of her Nota on the film page (#1742): the day, "não lembro",
// "já tinha visto", what she thought with its spoiler, and "só eu".
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { FilmWatchForm } from './film-watch'
import { FILM_WATCH } from './film-watch.copy'
import { dark, light } from './ds/theme-decorators'

const meta = {
  component: FilmWatchForm,
  args: {
    action: '/filme/tt9016502/acao',
    id: 'vistos:4a1c9e2b7d30',
    watch: {
      watched: '2026-11-15',
      text: 'O farol aceso no fim me pegou.',
      spoiler: true,
      private: false,
      rewatch: false,
    },
  },
  parameters: { tapTargets: true, axe: true },
  decorators: [light],
} satisfies Meta<typeof FilmWatchForm>

export default meta

type Story = StoryObj<typeof meta>

/** A day she said, what she thought with a spoiler, public. */
export const WithADay: Story = {
  play: async ({ canvasElement }) => {
    const part = within(canvasElement)
    await expect(
      part.getByRole('textbox', { name: new RegExp(`^${FILM_WATCH.day}`) }),
    ).toHaveValue('15/11/2026')
    await expect(
      part.getByRole('checkbox', { name: FILM_WATCH.onlyMe }),
    ).not.toBeChecked()
    await expect(
      part.getByRole('button', { name: FILM_WATCH.save }),
    ).toBeVisible()
  },
}

export const WithADayDark: Story = { decorators: [dark] }

/** "Não lembro", nothing written, only hers. */
export const Forgotten: Story = {
  args: {
    watch: {
      watched: null,
      text: null,
      spoiler: false,
      private: true,
      rewatch: true,
    },
  },
  play: async ({ canvasElement }) => {
    const part = within(canvasElement)
    await expect(
      part.getByRole('checkbox', { name: FILM_WATCH.forgot }),
    ).toBeChecked()
    await expect(
      part.getByRole('checkbox', { name: FILM_WATCH.rewatch }),
    ).toBeChecked()
    await expect(
      part.getByRole('textbox', { name: new RegExp(`^${FILM_WATCH.day}`) }),
    ).toHaveValue('')
  },
}
