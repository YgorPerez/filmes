// The top of the Cartaz: the three Forças, the key behind its "?" and the
// line of what changed, with what left the shelf behind "por quê".
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, within } from 'storybook/test'
import { Dropped, Legend, RedoneToast, Strength } from './billboard-top'
import { MODEL } from './billboard.fixture'

const meta = {
  component: Dropped,
  args: { billboard: MODEL },
} satisfies Meta<typeof Dropped>

export default meta

type Story = StoryObj<typeof meta>

/** "Refeito: 1 saiu, 1 novo.", and why behind "por quê". */
export const DroppedFilms: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.getByText(/^Refeito:/)).toBeVisible()
    await userEvent.click(page.getByText('por quê'))
    await expect(page.getByText(/Saiu da prateleira/)).toBeVisible()
  },
}

/** Right after Enviar (#934): the same line in the house toast, above
 * the tabs or the Cartaz's bar, until it is closed (#1217). Its "por quê"
 * hands over to the line's fold. */
const onClose = fn()
const onWhy = fn()

export const RedoneAfterSend: Story = {
  render: (args) => (
    <RedoneToast billboard={args.billboard} onClose={onClose} onWhy={onWhy} />
  ),
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    const toast = page.getByRole('status')
    await expect(toast).toHaveTextContent(/^Refeito:/)
    // The focus comes to it, so a screen reader says it (#1091).
    await expect(toast).toHaveFocus()
    await userEvent.click(page.getByRole('button', { name: 'por quê' }))
    await expect(onWhy).toHaveBeenCalled()
    await userEvent.click(page.getByLabelText('Fechar aviso'))
    await expect(onClose).toHaveBeenCalled()
  },
}

export const LegendBehindAsk: Story = {
  render: () => <Legend />,
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await userEvent.click(page.getByLabelText('O que querem dizer os pontos'))
    await expect(page.getByRole('img', { name: 'Força forte' })).toBeVisible()
  },
}

/** The whole key inside the window (#966). */
const insideWindow = async (canvasElement: HTMLElement) => {
  const page = within(canvasElement)
  await userEvent.click(page.getByLabelText('O que querem dizer os pontos'))
  const key = page.getByText(/^Os pontos antes/u).parentElement as HTMLElement
  const box = key.getBoundingClientRect()
  await expect(box.left).toBeGreaterThanOrEqual(0)
  await expect(box.right).toBeLessThanOrEqual(window.innerWidth)
}

/** The "?" beside the Session's date, at the left of the head, as on
 * `/sessoes/<id>` (#966): the key stays inside the window, phone or
 * desktop. */
export const LegendBesideTheDate: Story = {
  render: () => (
    <header className="flex items-center gap-sm">
      <h1 className="text-display font-stretch-condensed">sex., 20 de nov.</h1>
      <div>
        <Legend align="start" />
      </div>
    </header>
  ),
  play: async ({ canvasElement }) => insideWindow(canvasElement),
}

/** The "?" at the right of its row (the Cartaz's own top). */
export const LegendAtTheRight: Story = {
  render: () => (
    <div className="flex justify-end">
      <Legend />
    </div>
  ),
  play: async ({ canvasElement }) => insideWindow(canvasElement),
}

export const Strengths: Story = {
  render: () => (
    <p className="flex gap-xl">
      <Strength strength="strong" />
      <Strength strength="moderate" />
      <Strength strength="weak" />
    </p>
  ),
}
