// The toggle triplo (#1543): a filter of three states in the filter row,
// one tap each. Off (Tanto faz), and with a state on.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, within } from 'storybook/test'
import { TriToggle } from './tri-toggle'

const options = (current: string) =>
  [
    ['tanto-faz', 'Tanto faz', '/explorar'],
    ['sim', 'Já vi', '/explorar?visto=sim'],
    ['nao', 'Não vi', '/explorar?visto=nao'],
  ].map(([key, label, href]) => ({
    key: key ?? '',
    label: label ?? '',
    href: href ?? '',
    current: key === current,
  }))

const meta = {
  component: TriToggle,
  parameters: { axe: true, tapTargets: true },
  args: { label: 'Já vi', options: options('tanto-faz'), go: fn() },
  decorators: [
    (Story) => (
      <div className="bg-canvas p-4">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof TriToggle>

export default meta

type Story = StoryObj<typeof meta>

/** Off: Tanto faz is the state on; a tap on another goes there in place. */
export const Off: Story = {
  play: async ({ canvasElement, args }) => {
    const group = within(
      within(canvasElement).getByRole('group', { name: 'Já vi' }),
    )
    await expect(
      group.getByRole('link', { name: 'Tanto faz' }),
    ).toHaveAttribute('aria-current', 'true')
    await userEvent.click(group.getByRole('link', { name: 'Não vi' }))
    await expect(args.go).toHaveBeenCalledWith('nao')
  },
}

/** Não vi on: on the velvet's tint, each state still a link. */
export const On: Story = {
  args: { options: options('nao') },
  play: async ({ canvasElement }) => {
    const group = within(
      within(canvasElement).getByRole('group', { name: 'Já vi' }),
    )
    await expect(group.getByRole('link', { name: 'Não vi' })).toHaveAttribute(
      'aria-current',
      'true',
    )
    await expect(group.getByRole('link', { name: 'Já vi' })).toHaveAttribute(
      'href',
      '/explorar?visto=sim',
    )
  },
}
