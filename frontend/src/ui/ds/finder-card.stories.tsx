import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { FinderCard } from './finder-card'
import { dark, SAMPLE_FILMS } from './theme-decorators'

export default {
  title: 'Design system/Finder card',
  component: FinderCard,
  parameters: { axe: true, tapTargets: true, layout: 'fullscreen' },
  decorators: [dark],
} satisfies Meta<typeof FinderCard>

/** The card alone, as Explorar, search and the film page use it. */
export const Card: StoryObj<typeof FinderCard> = {
  render: () => (
    <ul className="grid w-[320px] grid-cols-2 gap-3 p-4">
      <li>
        <FinderCard
          film={{
            id: SAMPLE_FILMS[0]!.id,
            title: SAMPLE_FILMS[0]!.title,
            year: SAMPLE_FILMS[0]!.year,
            runtimeMinutes: 120,
            predicted: { value: 8.4, confidence: 0.7 },
            imdbRating: 7.9,
          }}
        />
      </li>
      <li>
        <FinderCard
          film={{
            id: 'serie',
            title: 'A viagem extraordinária do pequeno viajante',
            kind: 'show',
            seasonCount: 3,
            imdbRating: 8.4,
          }}
        />
      </li>
    </ul>
  ),
  play: async ({ canvasElement }) => {
    const [movie, series] = within(canvasElement).getAllByRole('listitem')
    const root = canvasElement.ownerDocument.documentElement
    const size = root.style.fontSize
    try {
      for (const [scale, runtime, confidence, imdb] of [
        [16, true, true, true],
        [21, false, true, true],
        [25, false, false, true],
        [32, false, false, false],
      ] as const) {
        root.style.fontSize = scale + 'px'
        await expect(
          parseFloat(
            getComputedStyle(movie!.querySelector('[data-card-fact]')!)
              .fontSize,
          ),
        ).toBeCloseTo(scale * 0.78125)
        await expect(movie!.innerText.includes('2h')).toBe(runtime)
        await expect(movie!.innerText.includes('70%')).toBe(confidence)
        await expect(movie!.innerText.includes('IMDb 7,9')).toBe(imdb)
        await expect(movie!.innerText).toContain('previsto 8,4')
        await expect(series!.innerText.includes('3 temporadas')).toBe(runtime)
        await expect(series!.innerText).toContain('IMDb 8,4')
        if (!runtime) {
          const title = within(series!)
            .getAllByText(/A viagem extraordinária/)
            .at(-1)!
          await expect(title.scrollHeight).toBeLessThanOrEqual(
            title.clientHeight,
          )
        }
        await expect(series!.offsetTop).toBe(movie!.offsetTop)
        await expect(movie!.scrollWidth).toBeLessThanOrEqual(movie!.clientWidth)
      }
    } finally {
      root.style.fontSize = size
    }
  },
}
