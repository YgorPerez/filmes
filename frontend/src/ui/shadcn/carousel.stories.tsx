// shadcn's Carousel (#1337): a row of cards a mouse moves. The stories run
// in a browser with a mouse, where Embla runs: the arrows page the row, the
// arrow keys move it, and a row that fits has no arrows.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { PosterCard } from '../ds/poster-card'
import { SAMPLE_FILMS } from '../ds/sample-films'
import {
  Carousel,
  CarouselContent,
  CarouselItem,
  CarouselNext,
  CarouselPrevious,
} from './carousel'

function Row({ count }: { count: number }) {
  return (
    <section aria-labelledby="row-title" className="font-ui">
      <Carousel>
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-3">
            <h2 id="row-title" className="text-title-m text-fg">
              Para você
            </h2>
            <div className="flex gap-1">
              <CarouselPrevious />
              <CarouselNext />
            </div>
          </div>
          <CarouselContent variant="shelf">
            {SAMPLE_FILMS.slice(0, count).map((film) => (
              <CarouselItem key={film.id} className="w-36">
                <PosterCard film={film} href={`#${film.id}`} />
              </CarouselItem>
            ))}
          </CarouselContent>
        </div>
      </Carousel>
    </section>
  )
}

const meta = {
  component: Row,
  args: { count: SAMPLE_FILMS.length },
  parameters: { axe: true },
} satisfies Meta<typeof Row>

export default meta

type Story = StoryObj<typeof meta>

/** Whether the last card is whole inside the row's viewport. */
function lastInView(canvasElement: HTMLElement): boolean {
  const view = canvasElement
    .querySelector('[data-slot="carousel-content"]')
    ?.getBoundingClientRect()
  const card = within(canvasElement)
    .getAllByRole('link')
    .at(-1)
    ?.getBoundingClientRect()
  if (!view || !card) return false
  return card.left >= view.left - 1 && card.right <= view.right + 1
}

/** The next arrow pages the row until the last card shows; then it is
 * off, and the arrow back is on. */
export const NextShowsMore: Story = {
  play: async ({ canvasElement }) => {
    const row = within(canvasElement)
    const next = await row.findByRole('button', { name: 'Próximos' })
    await waitFor(() => expect(next).toBeEnabled())
    await expect(lastInView(canvasElement)).toBe(false)
    await expect(row.getByRole('button', { name: 'Anteriores' })).toBeDisabled()
    for (
      let page = 0;
      page < 10 && !(next as HTMLButtonElement).disabled;
      page++
    ) {
      await userEvent.click(next)
      await waitFor(() =>
        expect(row.getByRole('button', { name: 'Anteriores' })).toBeEnabled(),
      )
    }
    await waitFor(() => expect(lastInView(canvasElement)).toBe(true))
    await expect(next).toBeDisabled()
  },
}

/** The arrow keys move the row, from a card in it. */
export const Keys: Story = {
  play: async ({ canvasElement }) => {
    const row = within(canvasElement)
    const back = await row.findByRole('button', { name: 'Anteriores' })
    row.getAllByRole('link')[0]?.focus()
    await userEvent.keyboard('{ArrowRight}')
    await waitFor(() => expect(back).toBeEnabled())
  },
}

/** A row that fits shows no arrow. */
export const Fits: Story = {
  args: { count: 2 },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).queryByRole('button', { name: 'Próximos' }),
    ).toBeNull()
  },
}
