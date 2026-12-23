import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn } from 'storybook/test'
import { StarScale } from './star-scale'
import { Stars } from './stars'
import { dark } from './theme-decorators'

// The scale of a Nota in stars (#2939), each way in, and a Nota written.

export default {
  title: 'Design system/Star scale',
  component: StarScale,
  parameters: { axe: true },
  decorators: [dark],
} satisfies Meta<typeof StarScale>

type Story = StoryObj<typeof StarScale>

const half = (rating: string) => ({
  name: `${rating} de 5 estrelas`,
  exact: true,
})

const onRate = fn()

/** A tap, a drag and the arrows, on the scale that rates at once. An old 8 opens on 4 stars. */
export const Tap: Story = {
  render: () => (
    <div className="p-4">
      <StarScale
        label="Sua nota"
        hint="Toque numa estrela, ou na metade dela."
        value={8}
        onRate={onRate}
      />
    </div>
  ),
  play: async ({ canvas, userEvent }) => {
    onRate.mockClear()
    const at = (rating: string) => canvas.getByRole('button', half(rating))
    await expect(at('4')).toHaveAttribute('aria-pressed', 'true')
    for (const button of canvas.getAllByRole('button'))
      await expect(button.offsetHeight).toBeGreaterThanOrEqual(44)

    await userEvent.click(at('4,5'))
    await expect(onRate).toHaveBeenLastCalledWith(9)

    // From the second star to the left half of the fifth.
    onRate.mockClear()
    const point = (rating: string) => {
      const box = at(rating).getBoundingClientRect()
      return { clientX: box.x + box.width / 2, clientY: box.y + 20 }
    }
    await userEvent.pointer([
      { keys: '[MouseLeft>]', target: at('2'), coords: point('2') },
      { target: at('3'), coords: point('3') },
      { target: at('4,5'), coords: point('4,5') },
      { keys: '[/MouseLeft]', target: at('4,5'), coords: point('4,5') },
    ])
    await expect(onRate).toHaveBeenCalledTimes(1)
    await expect(onRate).toHaveBeenLastCalledWith(9)

    // Tab stops on her Nota; an arrow walks half a star, and Enter gives it.
    onRate.mockClear()
    at('4').blur()
    ;(document.activeElement as HTMLElement).blur()
    await userEvent.tab()
    await expect(at('4')).toHaveFocus()
    await userEvent.keyboard('{ArrowLeft}')
    await expect(at('3,5')).toHaveFocus()
    await expect(onRate).not.toHaveBeenCalled()
    await userEvent.keyboard('{Enter}')
    await expect(onRate).toHaveBeenLastCalledWith(7)
  },
}

/** The scale of a form: what it opened with goes back unchanged. */
export const Field: Story = {
  render: () => (
    <form className="p-4" aria-label="Nota">
      <StarScale
        name="nota"
        defaultValue={9}
        formValue={(rating) => `${rating}/10`}
        none="sem nota"
      />
    </form>
  ),
  play: async ({ canvas, userEvent }) => {
    const posted = () =>
      new FormData(canvas.getByRole<HTMLFormElement>('form')).get('nota')
    const at = (rating: string) => canvas.getByRole('radio', half(rating))
    await expect(at('4,5')).toBeChecked()
    await expect(posted()).toBe('9/10')
    at('4,5').focus()
    await userEvent.keyboard('{ArrowLeft}')
    await expect(posted()).toBe('8/10')
    await userEvent.click(canvas.getByRole('radio', { name: 'sem nota' }))
    await expect(posted()).toBe('')
  },
}

/** Hers in the velvet, the app's in amber, each heard in full. */
export const Written: Story = {
  render: () => (
    <div className="flex flex-col items-start gap-3 p-4 text-body-l text-fg">
      <Stars rating={9} />
      <Stars rating={8.6} predicted confidence={0.84} forYou />
      <Stars rating={8} className="text-title-l" />
    </div>
  ),
  play: async ({ canvas }) => {
    await expect(canvas.getByText('4,5 de 5 estrelas')).toBeInTheDocument()
    await expect(
      canvas.getByText(
        'Nota prevista para você: 4,5 de 5 estrelas, com 84% de confiança',
      ),
    ).toBeInTheDocument()
  },
}
