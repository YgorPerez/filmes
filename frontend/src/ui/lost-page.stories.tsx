import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { LoadFailed } from './lost-page'
import { PageShapes } from './page-skeleton'
import { onScreen } from './screens/screen.fixture'

// A page while it opens and when it does not (#3169).

export default {
  title: 'Screens/PaginaLenta',
  component: PageShapes,
  ...onScreen('/explorar'),
} satisfies Meta<typeof PageShapes>

/** Up to the limit: its grey shapes, and the line only a screen reader has. */
export const Opening: StoryObj<typeof PageShapes> = {
  args: { shape: 'grid' },
}

/** At the limit, or at the second failure. */
export const NotOpened: StoryObj<typeof PageShapes> = {
  render: () => <LoadFailed />,
  play: async ({ canvasElement }) => {
    const alert = within(within(canvasElement).getByRole('alert'))
    await expect(
      alert.getByRole('link', { name: 'Ir para o início' }),
    ).toBeVisible()
    await expect(alert.queryByRole('button')).toBeNull()
  },
}
