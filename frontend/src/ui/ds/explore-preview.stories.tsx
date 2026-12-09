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
    await expect(page.getByText('Escolha do app')).toBeVisible()
    await userEvent.click(page.getByRole('button', { name: 'Tirar Brasil' }))
    await expect(page.getByText('15 filmes')).toBeVisible()
    await userEvent.click(page.getByRole('button', { name: 'Desfazer' }))
    await expect(page.getByText('4 filmes')).toBeVisible()
    // The notice closed by hand takes the undo with it.
    await userEvent.click(page.getByRole('button', { name: 'Tirar Brasil' }))
    await userEvent.click(page.getByRole('button', { name: 'Fechar aviso' }))
    await expect(page.queryByRole('button', { name: 'Desfazer' })).toBeNull()
  },
}

/** Films or shows: the switch keeps the pick. */
export const Dark: Story = {
  decorators: [
    (Story) => (
      <div data-theme="dark">
        <Story />
      </div>
    ),
  ],
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.getByText('15 filmes')).toBeVisible()
    await userEvent.click(page.getByRole('radio', { name: 'Séries' }))
    await expect(page.getByRole('radio', { name: 'Séries' })).toBeChecked()
  },
}

/** The sheet closed without "Ver": the draft goes, the band stays. */
export const ClosedWithoutVer: Story = {
  args: { initialFilters: { genre: { Drama: 'include' } } },
  decorators: [
    (Story) => (
      <div data-theme="light">
        <Story />
      </div>
    ),
  ],
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await userEvent.click(page.getByRole('button', { name: /^Filtros · 1/ }))
    const sheet = within(
      within(document.body).getByRole('dialog', { name: 'Filtros' }),
    )
    await userEvent.click(sheet.getByRole('button', { name: /^Brasil/ }))
    await userEvent.click(sheet.getByRole('button', { name: 'Fechar' }))
    await expect(page.getByText('10 filmes')).toBeVisible()
  },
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
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText('Carregando filmes'),
    ).toBeInTheDocument()
    await expect(
      canvasElement.querySelector('[aria-busy="true"]'),
    ).not.toBeNull()
  },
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
  // The empty state clears the filters.
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('heading', { name: 'Nenhum filme com esses filtros' }),
    ).toBeVisible()
    await userEvent.click(page.getByRole('button', { name: 'Limpar filtros' }))
    await expect(page.getByText('15 filmes')).toBeVisible()
  },
}
