// Meu gosto's "Quem cuida de você": Iara, who claimed her Pessoa, kept by
// Bruno and Vera.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { parseAction } from '#/content/person-action'
import { KeepersFold } from './person-keepers'
import { KEEPERS } from './person-keepers.copy'

const meta = {
  component: KeepersFold,
  parameters: { layout: 'padded' },
  args: {
    slug: 'iara',
    open: true,
    keepers: [
      { person: 'bruno', name: 'Bruno' },
      { person: 'vera', name: 'Vera' },
    ],
  },
} satisfies Meta<typeof KeepersFold>

export default meta

type Story = StoryObj<typeof meta>

export const TwoKeepers: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText('Bruno')).toBeVisible()
    await userEvent.click(canvas.getAllByText('Tirar')[0]!)
    await expect(
      canvas.getByRole('button', { name: 'Tirar Bruno' }),
    ).toBeVisible()
    await expect(canvas.getByText(KEEPERS.title(2))).toBeVisible()
    // Each "Tirar" posts its keeper to her page's action.
    const form = canvas.getByRole('form', { name: KEEPERS.confirm('Vera') })
    await expect(form).toHaveAttribute('action', '/pessoas/iara/acao')
    await expect(parseAction(new FormData(form as HTMLFormElement))).toEqual({
      kind: 'dropKeeper',
      keeper: 'vera',
    })
  },
}

/** No keeper, no fold. */
export const NoKeeper: Story = {
  args: { keepers: [], open: false },
  play: async ({ canvasElement }) => {
    await expect(canvasElement).toBeEmptyDOMElement()
  },
}

/** Taking the last keeper away leaves only what the post did. */
export const LastKeeperGone: Story = {
  args: { keepers: [], open: false, status: <p>Tirado agora.</p> },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText('Tirado agora.')).toBeVisible()
    await expect(canvas.queryByText(KEEPERS.title(0))).toBeNull()
  },
}
