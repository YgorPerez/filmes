import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { CARD_LINK, FinderCard, FinderCardSkeleton } from './finder-card'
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
            predicted: { value: 8.6, confidence: 0.7 },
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
        [21, false, false, true],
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
        await expect(movie!.innerText).toMatch(/4,5\s+pra você/)
        await expect(series!.innerText.includes('3 temporadas')).toBe(runtime)
        await expect(series!.innerText).toContain('IMDb 8,4')
        if (!runtime) {
          const title = within(series!)
            .getAllByText(/A viagem extraordinária/)
            .at(-1)!
          // Two lines at most, so a row's cards keep one height (#2938).
          await expect(title.clientHeight).toBeLessThanOrEqual(
            Math.ceil(parseFloat(getComputedStyle(title).lineHeight) * 2),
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

/** The seal over the poster's corner (Escolha do app), a seen title's
 * Já vi, and the skeletons the grid holds while it loads (#2718). */
export const SealAndSkeleton: StoryObj<typeof FinderCard> = {
  render: () => (
    <ul className="grid w-[390px] grid-cols-3 gap-x-3 gap-y-5 p-4">
      <li>
        <a
          href="#pick"
          aria-label="Cidade de Deus, Escolha do app"
          className={CARD_LINK}
        >
          <FinderCard
            seal="Escolha do app"
            film={{ id: 'pick', title: 'Cidade de Deus', year: 2002 }}
          />
        </a>
      </li>
      <li>
        <a
          href="#seen"
          aria-label="Central do Brasil, Já vi"
          className={CARD_LINK}
        >
          <FinderCard
            film={{
              id: 'seen',
              title: 'Central do Brasil',
              year: 1998,
              seen: 9,
            }}
          />
        </a>
      </li>
      <li>
        <FinderCardSkeleton />
      </li>
    </ul>
  ),
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.getByText('Escolha do app')).toBeVisible()
    await expect(page.getByText('4,5')).toBeVisible()
  },
}

/** A Lançamento: its date where the year goes and the original title
 * under the title (#1971); one out of the Catálogo has no link. */
export const Release: StoryObj<typeof FinderCard> = {
  render: () => (
    <div className="w-[160px] p-4">
      <FinderCard
        heading="h3"
        film={{ id: 'r', title: 'Guardiões: Hora Final', imdbRating: 7.1 }}
        release={{ date: '20 de nov.', originalTitle: 'Guardians: Final Hour' }}
      />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.queryByRole('link')).toBeNull()
    await expect(page.getByText('Guardians: Final Hour')).toBeVisible()
    await expect(page.getByText('20 de nov.')).toBeVisible()
  },
}
