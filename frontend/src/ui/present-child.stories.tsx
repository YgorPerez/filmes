// "Por causa de" (#1116): the child Restrição a child among the Presentes
// turns on, inside a form whose Presentes it follows.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { PresentChild } from './present-child'

const PEOPLE = [
  { person: 'bruno', name: 'Bruno' },
  { person: 'luna', name: 'Luna', childAge: 6, childBirthYear: 2019 },
]

const meta = {
  component: PresentChild,
  parameters: { layout: 'padded' },
  args: { people: PEOPLE, selected: ['bruno', 'luna'] },
  render: (args) => (
    <form aria-label="Nova Sessão" className="flex flex-col gap-md">
      {args.people.map((p) => (
        <label key={p.person} className="flex gap-sm">
          <input
            type="checkbox"
            name="presentes"
            value={p.person}
            defaultChecked={args.selected.includes(p.person)}
          />
          {p.name}
        </label>
      ))}
      <PresentChild {...args} />
    </form>
  ),
} satisfies Meta<typeof PresentChild>

export default meta

type Story = StoryObj<typeof meta>

export const Checked: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const box = canvas.getByRole('checkbox', { name: 'Criança de 6 anos' })
    await expect(box).toBeChecked()
    await expect(box).toHaveAttribute('value', '6')
    await expect(canvas.getByText(/por causa de Luna/)).toBeVisible()
    // Why 6 and not 7 (#1212).
    await expect(
      canvas.getByText(/^Nasceu em 2019: conta 6 anos/),
    ).toBeVisible()
  },
}

export const OffTonight: Story = {
  args: { off: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('checkbox', { name: 'Criança de 6 anos' }),
    ).not.toBeChecked()
  },
}

export const FollowsThePresentes: Story = {
  args: { selected: ['bruno'] },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.queryByText(/por causa de/)).toBeNull()
    await userEvent.click(canvas.getByRole('checkbox', { name: 'Luna' }))
    await expect(canvas.getByText(/por causa de Luna/)).toBeVisible()
    await userEvent.click(canvas.getByRole('checkbox', { name: 'Luna' }))
    await expect(canvas.queryByText(/por causa de/)).toBeNull()
  },
}

/** Two children: the youngest marked names the Restrição. */
export const YoungestOfTwo: Story = {
  args: {
    people: [...PEOPLE, { person: 'teo', name: 'Teo', childAge: 9 }],
    selected: ['bruno', 'teo'],
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('checkbox', { name: 'Criança de 9 anos' }),
    ).toHaveAttribute('value', '9')
    await userEvent.click(canvas.getByRole('checkbox', { name: 'Luna' }))
    await expect(
      canvas.getByRole('checkbox', { name: 'Criança de 6 anos' }),
    ).toHaveAttribute('value', '6')
  },
}

/** Outside a form it keeps the Presentes it was given; a baby only gets
 * free films. */
export const Baby: Story = {
  render: (args) => <PresentChild {...args} />,
  args: {
    people: [{ person: 'bia', name: 'Bia', childAge: 0 }],
    selected: ['bia'],
  },
  play: async ({ canvasElement }) => {
    const box = within(canvasElement).getByRole('checkbox', {
      name: 'Com criança: só filmes livres',
    })
    await expect(box).toBeChecked()
    await expect(box).toHaveAttribute('value', '0')
  },
}
