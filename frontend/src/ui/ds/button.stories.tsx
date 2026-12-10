import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, within } from 'storybook/test'
import { Button, IconButton } from './button'
import { dark, light } from './theme-decorators'

const meta = {
  title: 'Design system/Button',
  parameters: { axe: true, tapTargets: true },
  component: Button,
  args: { children: 'Ver 1.284 filmes', onClick: fn() },
  decorators: [light],
} satisfies Meta<typeof Button>

export default meta

type Story = StoryObj<typeof meta>

/** The screen's one main action. */
export const Primary: Story = {
  play: async ({ args, canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole('button'))
    await expect(args.onClick).toHaveBeenCalled()
  },
}

export const Secondary: Story = {
  args: { variant: 'secondary', children: 'Já vi', icon: 'eye' },
}

export const Quiet: Story = {
  args: { variant: 'quiet', children: 'Limpar tudo' },
}

export const Danger: Story = {
  args: { variant: 'danger', children: 'Excluir a Sessão' },
}

/** The full-width action at a sheet's foot. */
export const Large: Story = { args: { size: 'lg' } }

/** Disabled, the primary is neutral, never a faded velvet that reads as
 * the light velvet of a choice (#1350). */
export const Disabled: Story = {
  args: { disabled: true },
  render: (args) => (
    <>
      <Button {...args} />
      <span data-probe className="bg-sunken" />
    </>
  ),
  play: async ({ canvasElement }) => {
    const button = within(canvasElement).getByRole('button')
    const probe = canvasElement.querySelector('[data-probe]')
    if (!probe) throw new Error('no probe')
    await expect(button).toBeDisabled()
    await expect(getComputedStyle(button).backgroundColor).toBe(
      getComputedStyle(probe).backgroundColor,
    )
  },
}

export const DisabledDark: Story = { ...Disabled, decorators: [dark] }

/** All four, in the dark room. */
export const AllDark: Story = {
  decorators: [dark],
  render: () => (
    <div className="flex flex-wrap gap-2">
      <Button>Quero ver</Button>
      <Button variant="secondary" icon="eye">
        Já vi
      </Button>
      <Button variant="quiet">Limpar tudo</Button>
      <Button variant="danger">Excluir</Button>
      <IconButton icon="filter" label="Filtros" />
    </div>
  ),
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('button', { name: 'Filtros' }),
    ).toBeVisible()
  },
}
