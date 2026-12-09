// Whoever is not a chip of "Quem vai assistir?" (#1156): the combobox of
// the Pessoas she follows and keeps, with "Criar pessoa nova" last, and the
// select that stands for it before the JavaScript.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, within } from 'storybook/test'
import { AttendeeCombobox, AttendeeSelect } from './attendee-combobox'
import { SESSIONS } from './sessions.copy'

const copy = SESSIONS.form.others

const OPTIONS = [
  { person: 'iara', name: 'Iara' },
  { person: 'quim', name: 'Quim' },
  { person: 'ze', name: 'Zé Maria' },
]

const meta = {
  component: AttendeeCombobox,
  args: { options: OPTIONS, onPick: fn(), onCreate: fn() },
  // Room for the list under the field.
  decorators: [
    (Story) => (
      <div className="min-h-80">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof AttendeeCombobox>

export default meta

type Story = StoryObj<typeof meta>

const field = (canvasElement: HTMLElement) =>
  within(canvasElement).getByRole('combobox', { name: new RegExp(copy.label) })

export const Closed: Story = {
  play: async ({ canvasElement }) => {
    await expect(field(canvasElement)).toHaveAttribute('aria-expanded', 'false')
    await expect(
      field(canvasElement).getBoundingClientRect().height,
    ).toBeGreaterThanOrEqual(44)
  },
}

/** Open: everyone, then "Criar pessoa nova". */
export const Open: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(field(canvasElement))
    await expect(
      canvas.getAllByRole('option').map((item) => item.textContent),
    ).toEqual(['Iara', 'Quim', 'Zé Maria', copy.create])
  },
}

/** By name, without accents; the pick goes to the page. */
export const Searched: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    await userEvent.type(field(canvasElement), 'ze')
    await expect(
      canvas.getAllByRole('option').map((item) => item.textContent),
    ).toEqual(['Zé Maria', copy.createNamed('ze')])
    await userEvent.keyboard('{Enter}')
    await expect(args.onPick).toHaveBeenCalledWith('ze')
    await expect(field(canvasElement)).toHaveValue('')
  },
}

/** Nobody by that name: only "Criar pessoa nova", with the name typed. */
export const Nobody: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    await userEvent.type(field(canvasElement), 'Nina')
    await expect(canvas.getByText(copy.none)).toBeVisible()
    await userEvent.click(
      canvas.getByRole('option', { name: copy.createNamed('Nina') }),
    )
    await expect(args.onCreate).toHaveBeenCalledWith('Nina')
  },
}

/** Editar o pedido: nobody is made there. */
export const WithoutCreate: Story = {
  args: { onCreate: undefined },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(field(canvasElement))
    await expect(canvas.getAllByRole('option')).toHaveLength(3)
  },
}

/** Before the JavaScript: the same list in a select of `presentes`. */
export const BeforeJavaScript: Story = {
  render: () => <AttendeeSelect options={OPTIONS} />,
  play: async ({ canvasElement }) => {
    const select = within(canvasElement).getByRole('combobox', {
      name: new RegExp(copy.label),
    })
    await expect(select).toHaveAttribute('name', 'presentes')
    await expect(select).toHaveValue('')
    await userEvent.selectOptions(select, 'quim')
    await expect(select).toHaveValue('quim')
  },
}
