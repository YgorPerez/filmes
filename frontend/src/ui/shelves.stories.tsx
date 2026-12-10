// The home's Prateleiras (#654): the rows, while they load, none that came,
// and the line of a Dono with few Notas (#1042).
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { Shelves, ShelvesLoading } from './shelves'
import { SHELVES } from './shelves.copy'
import { SHELVES_DATA } from './shelves.fixture'

const meta = {
  component: Shelves,
  args: { shelves: SHELVES_DATA },
} satisfies Meta<typeof Shelves>

export default meta

type Story = StoryObj<typeof meta>

export const Rows: Story = {
  play: async ({ canvasElement }) => {
    const forYou = within(canvasElement).getByRole('region', {
      name: 'Para você',
    })
    await expect(
      within(forYou).getByRole('link', { name: /Pequenos Milagres/ }),
    ).toHaveAttribute('href', '/filme/tt9000601')
    // Each shelf is a titled row whose posters open the film's page, the
    // film named with its year.
    const light = within(
      within(canvasElement).getByRole('region', { name: 'Leve' }),
    )
    const links = light.getAllByRole('link')
    // Pequenos Milagres opens "Para você": "Leve" moves it to its end.
    await expect(links.map((a) => a.getAttribute('href'))).toEqual([
      '/filme/tt9000501',
      '/filme/tt9000203',
      '/filme/tt9000601',
    ])
    await expect(light.getByRole('link', { name: /^Barulho\s*2013$/u })).toBe(
      links[0],
    )
  },
}

/** Her Nota prevista on each card that has one, and no row opening on the
 * films a row above it opened on (#1228). */
export const PredictedAndStaggered: Story = {
  play: async ({ canvasElement }) => {
    const forYou = within(
      within(canvasElement).getByRole('region', { name: 'Para você' }),
    )
    await expect(
      forYou.getByRole('link', { name: /Pequenos Milagres/ }),
    ).toHaveTextContent(/previsto 8,6\s*para você/u)
    const list = within(
      within(canvasElement).getByRole('region', { name: 'Da sua lista' }),
    )
    await expect(
      list.getAllByRole('link').map((a) => a.getAttribute('href')),
    ).toEqual([
      '/filme/tt9000303',
      '/filme/tt9000102',
      '/filme/tt9000601',
      '/filme/tt9000104',
    ])
  },
}

export const Loading: Story = {
  render: () => <ShelvesLoading />,
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('status')).toHaveTextContent(
      'Separando os filmes…',
    )
  },
}

export const Empty: Story = {
  args: { shelves: { hidden: false, shelves: [] } },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText(SHELVES.none)).toBeVisible()
    await expect(within(canvasElement).queryByRole('region')).toBeNull()
  },
}

export const FewRatings: Story = {
  args: {
    shelves: { hidden: true, shelves: [] },
    goal: { ratings: 11, needed: 20 },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText(SHELVES.few(11, 20))).toBeVisible()
    await expect(
      canvas.getByRole('region', { name: SHELVES.fewTitle }),
    ).toHaveTextContent('Faltam 9.')
    await expect(
      canvas.getByRole('link', { name: SHELVES.rate }),
    ).toHaveAttribute('href', '/meu-gosto/notas')
  },
}
