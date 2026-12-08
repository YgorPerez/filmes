// Who is in the Session, under the Cartaz's date (#1090): every name
// whole on a 390px phone, each a link to her page.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { SessionPeople } from './session-people'

const meta = {
  component: SessionPeople,
  args: {
    people: [
      { slug: 'bruno', name: 'Bruno', label: 'Você', self: true },
      { slug: 'romualda', name: 'Romualda', label: 'Romualda', self: false },
      {
        slug: 'simone-miguel',
        name: 'Simone Miguel',
        label: 'Simone Miguel',
        self: false,
      },
      { slug: 'teo', name: 'Teo', label: 'Teo', self: false },
    ],
  },
  // A 390px phone less its 16px gutters.
  render: (args) => (
    <div className="w-[358px]">
      <SessionPeople {...args} />
    </div>
  ),
} satisfies Meta<typeof SessionPeople>

export default meta

type Story = StoryObj<typeof meta>

export const FourPresentes: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.getByRole('link', { name: 'Você' })).toHaveAttribute(
      'href',
      '/meu-gosto',
    )
    const longest = page.getByRole('link', { name: 'Simone Miguel' })
    await expect(longest).toHaveAttribute('href', '/pessoas/simone-miguel')
    // Whole, inside the phone's width: they wrap, never cut.
    const line = longest.closest('p')!
    await expect(line.scrollWidth).toBeLessThanOrEqual(line.clientWidth)
    await expect(line).toHaveTextContent('Você, Romualda, Simone Miguel e Teo')
  },
}

/** Another Conta's Pessoa (#516): her name, with no link to a 404. */
export const OtherConta: Story = {
  args: { pages: ['bruno', 'teo'] },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.queryByRole('link', { name: 'Romualda' })).toBeNull()
    await expect(page.getByText('Romualda')).toBeVisible()
    await expect(page.getByRole('link', { name: 'Teo' })).toBeVisible()
  },
}
