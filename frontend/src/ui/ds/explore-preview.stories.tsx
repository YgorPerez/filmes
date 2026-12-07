// The design system at work on a sketch of Explorar, for the owner's
// approval (#986). Open on the phone viewport, in both themes.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { ExplorePreview } from './explore-preview'

const meta = {
  title: 'Design system/Preview: Explorar',
  component: ExplorePreview,
  parameters: { layout: 'fullscreen', axe: true, tapTargets: true },
} satisfies Meta<typeof ExplorePreview>

export default meta

type Story = StoryObj<typeof meta>

/** Filter, see the count move, apply, take one out and undo. */
export const Light: Story = {
  decorators: [
    (Story) => (
      <div data-theme="light">
        <Story />
      </div>
    ),
  ],
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await userEvent.click(page.getAllByRole('button', { name: /^Filtros/ })[0]!)
    const sheet = within(
      within(document.body).getByRole('dialog', { name: 'Filtros' }),
    )
    await userEvent.click(sheet.getByRole('button', { name: /^Brasil/ }))
    await userEvent.click(sheet.getByRole('button', { name: 'Ver 4 filmes' }))
    await expect(page.getByText('4 filmes')).toBeVisible()
    await userEvent.click(page.getByRole('button', { name: 'Tirar Brasil' }))
    await expect(page.getByText('15 filmes')).toBeVisible()
    await userEvent.click(page.getByRole('button', { name: 'Desfazer' }))
    await expect(page.getByText('4 filmes')).toBeVisible()
  },
}

export const Dark: Story = {
  decorators: [
    (Story) => (
      <div data-theme="dark">
        <Story />
      </div>
    ),
  ],
}

export const Loading: Story = {
  args: { loading: true },
  decorators: [
    (Story) => (
      <div data-theme="dark">
        <Story />
      </div>
    ),
  ],
}

export const SheetOpen: Story = {
  args: {
    initialSheet: true,
    initialFilters: { genre: { Drama: 'include', Terror: 'exclude' } },
  },
  decorators: [
    (Story) => (
      <div data-theme="dark">
        <Story />
      </div>
    ),
  ],
}

export const Empty: Story = {
  args: {
    initialFilters: {
      genre: { Terror: 'include', Animação: 'include' },
      country: { Brasil: 'include' },
    },
  },
  decorators: [
    (Story) => (
      <div data-theme="light">
        <Story />
      </div>
    ),
  ],
}
