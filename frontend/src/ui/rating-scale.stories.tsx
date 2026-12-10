// The one 1–10 scale of a Nota (#923): as the radios of a form (the Diário,
// the film's page, Contar como foi) and as the buttons Dar notas taps.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, within } from 'storybook/test'
import { RatingScale } from './rating-scale'
import { RATING_SCALE } from './rating-scale.copy'

const meta = {
  component: RatingScale,
  args: { name: 'nota' },
} satisfies Meta<typeof RatingScale>

export default meta

type Story = StoryObj<typeof meta>

/** A form's field: "sem Nota" under it, 8 marked, and her current Nota
 * said above (the Diário). */
export const FormField: Story = {
  args: {
    name: 'nota',
    defaultValue: 8,
    none: 'sem Nota',
    formValue: (n) => `${n}/10`,
    hint: 'Sua Nota atual: 8 (Letterboxd). Ela já vem marcada; mude se quiser.',
  },
  decorators: [
    (Story) => (
      <form>
        <Story />
      </form>
    ),
  ],
  play: async ({ canvasElement }) => {
    const group = within(canvasElement).getByRole('group', {
      name: RATING_SCALE.label,
    })
    const posted = () =>
      new FormData(canvasElement.querySelector('form')!).get('nota')
    // Ten Notas and "sem Nota".
    await expect(within(group).getAllByRole('radio')).toHaveLength(11)
    await expect(
      within(group).getByRole('radio', { name: RATING_SCALE.option(8) }),
    ).toBeChecked()
    await userEvent.click(
      within(group).getByRole('radio', { name: RATING_SCALE.option(3) }),
    )
    await expect(
      within(group).getByRole('radio', { name: RATING_SCALE.option(3) }),
    ).toBeChecked()
    // The form posts the Nota as the screen asks, and nothing for "sem Nota".
    await expect(posted()).toBe('3/10')
    await userEvent.click(
      within(group).getByRole('radio', { name: 'sem Nota' }),
    )
    await expect(posted()).toBe('')
  },
}

/** No Nota yet: "sem Nota" marked, outlined with its ✓ since it is only the
 * default; a Nota she picks is the velvet of a choice (#1282). */
export const Empty: Story = {
  args: { name: 'nota', none: 'sem Nota' },
  decorators: [
    (Story) => (
      <form>
        <Story />
      </form>
    ),
  ],
  play: async ({ canvasElement }) => {
    const group = within(canvasElement).getByRole('group', {
      name: RATING_SCALE.label,
    })
    const none = within(group).getByRole('radio', { name: 'sem Nota' })
    const three = within(group).getByRole('radio', {
      name: RATING_SCALE.option(3),
    })
    // The weight of "sem Nota", not its fill: the colours fade in, so a read
    // right after a tap would see the old fill. Chosen is bold; the quiet
    // default is not. (A cell's digits are bold either way.)
    const weight = (radio: HTMLElement) =>
      Number(getComputedStyle(radio.closest('label')!).fontWeight)
    await expect(none).toBeChecked()
    await expect(weight(none)).toBeLessThan(700)
    await userEvent.click(three)
    await expect(three).toBeChecked()
    await userEvent.click(none)
    await expect(none).toBeChecked()
    await expect(three).not.toBeChecked()
    await expect(weight(none)).toBeLessThan(700)
  },
}

/** A chosen Nota is the velvet outline on the light velvet (#1350), so the
 * form's submit stays the screen's one filled velvet; axe checks the text
 * in both rooms. */
export const ChosenIsTint: Story = {
  parameters: { axe: true },
  args: { name: 'nota', defaultValue: 7 },
  decorators: [
    (Story) => (
      <form>
        <Story />
        <span data-probe className="bg-brand-tint" />
      </form>
    ),
  ],
  play: async ({ canvasElement }) => {
    const seven = within(canvasElement).getByRole('radio', {
      name: RATING_SCALE.option(7),
    })
    const probe = canvasElement.querySelector('[data-probe]')
    if (!probe) throw new Error('no probe')
    await expect(seven).toBeChecked()
    await expect(
      getComputedStyle(seven.closest('label')!).backgroundColor,
    ).toBe(getComputedStyle(probe).backgroundColor)
  },
}

/** The group named as the screen says it, the name unseen. */
export const OwnLabel: Story = {
  args: { label: 'Sua nota, de 1 a 10', showLabel: false },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('group', { name: 'Sua nota, de 1 a 10' }),
    ).toBeVisible()
  },
}

/** The buttons, with the Nota held here as Dar notas holds it. */
function Tapped() {
  const [value, setValue] = useState<number | null>(null)
  return <RatingScale value={value} onRate={setValue} />
}

export const Buttons: Story = {
  render: () => <Tapped />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const seven = canvas.getByRole('button', { name: RATING_SCALE.option(7) })
    await userEvent.click(seven)
    await expect(seven).toHaveAttribute('aria-pressed', 'true')
  },
}
