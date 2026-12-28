import { cardLabel } from '@filmes/finder/title-card'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { CARD_LINK, FinderCard } from './finder-card'
import { FinderCardSkeleton } from './finder-card-skeleton'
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
            year: 1998,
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
      for (const [scale, year, forYou] of [
        [16, true, true],
        [21, true, false],
        [25, false, false],
        [32, false, false],
      ] as const) {
        root.style.fontSize = scale + 'px'
        const facts = movie!.querySelector<HTMLElement>('[data-card-fact]')!
        await expect(parseFloat(getComputedStyle(facts).fontSize)).toBeCloseTo(
          scale * 0.78125,
        )
        // One score, on the one line, with no confidence and no length.
        await expect(facts.innerText.includes('1998')).toBe(year)
        await expect(facts.innerText.includes('pra você')).toBe(forYou)
        await expect(facts.innerText).toContain('4,5')
        await expect(movie!.innerText).not.toMatch(/IMDb|70%|2h/)
        await expect(series!.innerText).toContain('IMDb 8,4')
        for (const text of [facts.lastElementChild!, facts])
          await expect(
            Math.round(text.getBoundingClientRect().bottom),
          ).toBeLessThanOrEqual(Math.ceil(facts.getBoundingClientRect().bottom))
        // A long title, a short one, the same card (#2940).
        await expect(series!.scrollHeight).toBe(movie!.scrollHeight)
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

/** A Lançamento: its date where the year goes and the second name
 * under them (#1971, #2940); one out of the Catálogo has no link. */
export const Release: StoryObj<typeof FinderCard> = {
  render: () => (
    <div className="w-[160px] p-4">
      <FinderCard
        heading="h3"
        film={{
          id: 'r',
          title: 'Guardiões: Hora Final',
          imdbRating: 7.1,
          secondTitle: 'Guardians: Final Hour',
        }}
        release={{ date: '20 de nov.' }}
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

const names = [
  { id: 'one', title: 'Vila Serena' },
  { id: 'two', title: 'O Farol', secondTitle: 'Toudai' },
  {
    id: 'long',
    title: 'As muitas viagens do pequeno faroleiro',
    secondTitle: 'Chiisana Toudaimori no Nagai Tabi',
  },
]

export const ProfileNames: StoryObj<typeof FinderCard> = {
  render: () => (
    <ul className="grid w-[320px] grid-cols-3 gap-2 p-3">
      {names.map((film) => (
        <li className="min-w-0" key={film.id}>
          <a
            href={'#' + film.id}
            aria-label={cardLabel(film)}
            className={CARD_LINK}
          >
            <FinderCard film={film} />
          </a>
        </li>
      ))}
    </ul>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('link', { name: 'Vila Serena' }),
    ).toBeVisible()
    await expect(
      canvas.getByRole('link', { name: 'O Farol, Toudai' }),
    ).toBeVisible()
    await expect(canvas.getByText('Toudai')).toBeVisible()
    await expect(
      canvas.getByRole('link', {
        name: 'As muitas viagens do pequeno faroleiro, Chiisana Toudaimori no Nagai Tabi',
      }),
    ).toBeVisible()
    await expect(
      canvas.getByText('Chiisana Toudaimori no Nagai Tabi'),
    ).toBeVisible()
    for (const item of canvas.getAllByRole('listitem'))
      await expect(item.scrollWidth).toBeLessThanOrEqual(item.clientWidth)
  },
}
