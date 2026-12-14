// A film's tape on the Link da Sessão: the poster, or the title without
// one.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { FilmCover } from './film-cover'

const meta = {
  component: FilmCover,
  args: {
    poster: null,
    title: 'Um Sonho de Liberdade',
    sizes: '120px',
    className: 'w-[120px]',
  },
} satisfies Meta<typeof FilmCover>

export default meta

type Story = StoryObj<typeof meta>

export const WithTitle: Story = {
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText('Um Sonho de Liberdade'),
    ).toBeVisible()
  },
}

/** A narrow tape writes the title too, set smaller: never a lone initial,
 * which beside a rank reads as a number ("O" as 0, #1225). */
export const Small: Story = {
  args: { small: true, className: 'w-[48px]' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText('Um Sonho de Liberdade')).toBeVisible()
    await expect(canvas.queryByText('U')).toBeNull()
  },
}

/** A poster that does not load: the title on the cover. */
export const BrokenPoster: Story = {
  args: { poster: '/nao-existe.jpg', title: 'Vento Norte' },
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByText('Vento Norte'),
    ).toBeVisible()
  },
}

/** A narrow tape, the Feed's 64px: a long title wraps at word breaks and
 * shrinks with the tape, from its top, never cut inside a word ("Noir
 * essenci", #1105). */
export const NarrowLongTitle: Story = {
  args: {
    title: 'O Agente da U.N.C.L.E.: Noir essencial',
    sizes: '64px',
    className: 'w-16',
  },
  play: async ({ canvasElement }) => {
    const title = within(canvasElement).getByText(/U\.N\.C\.L\.E\./)
    await expect(title.scrollWidth).toBeLessThanOrEqual(title.clientWidth)
    await expect(title.scrollHeight).toBeLessThanOrEqual(title.clientHeight)
    const box = title.parentElement?.getBoundingClientRect()
    await expect(title.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      box?.bottom ?? 0,
    )
    await expect(
      title.getBoundingClientRect().top - (box?.top ?? 0),
    ).toBeLessThanOrEqual(10)
  },
}

/** Small tapes with no width of their own, side by side: each one the
 * same 40px, whatever its title (the group stats' "P", "I", "R", #1105). */
export const SmallSameHeight: Story = {
  render: (args) => (
    <div className="flex items-start gap-2">
      {['Pacto de Sangue', 'Ida', 'Wolf'].map((title) => (
        <FilmCover key={title} {...args} title={title} className={undefined} />
      ))}
    </div>
  ),
  args: { small: true },
  play: async ({ canvasElement }) => {
    const heights = [
      ...canvasElement.querySelectorAll('.aspect-\\[2\\/3\\]'),
    ].map((box) => box.getBoundingClientRect().height)
    await expect(heights).toHaveLength(3)
    await expect(new Set(heights).size).toBe(1)
    await expect(heights[0]).toBeCloseTo(60, 0)
  },
}
