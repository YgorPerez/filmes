import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { STATS_PAGE } from '@filmes/finder/stats-page'
import { smallTapTargets } from '#/platform/storybook/tap-targets'
import { StatsScreen } from '../stats'
import { BRUNO_STATS } from './people-stats-samples.fixture'
import { onScreen, STORY_OWNER } from './screen.fixture'
import { FEW_TITLES, MANY_TITLES } from './stats-opening-samples.fixture'

// `/pessoas/bruno/estatisticas`, Bruno's own Estatísticas (#620), reached
// from Você: of all time, of a year and with little to count (#3193).

export default {
  title: 'Screens/PessoaEstatisticas',
  component: StatsScreen,
  ...onScreen('/pessoas/bruno/estatisticas'),
  args: {
    slug: STORY_OWNER.person,
    own: true,
    page: BRUNO_STATS,
    kind: 'all',
  },
} satisfies Meta<typeof StatsScreen>

/** What is under 44px: a bar of a chart alone, as wide as twelve of them
 * let it on a phone and over 150px tall. */
const smallTargets = (page: HTMLElement) => {
  const bars = new Set(
    [...page.querySelectorAll('[data-bars] button')].flatMap((bar) =>
      smallTapTargets({ querySelectorAll: () => [bar] } as never),
    ),
  )
  return smallTapTargets(page).filter((small) => !bars.has(small))
}

/** The page opens with the posters of each chart's most telling part; a
 * bar and a number show theirs, and "Ver todos" opens the whole list. */
export const Web: StoryObj<typeof StatsScreen> = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement).getByRole('main')
    const canvas = within(page)
    await expect(
      canvas.getByRole('list', { name: 'Novembro: 21 títulos' }),
    ).toBeVisible()
    await userEvent.click(
      canvas.getByRole('button', { name: 'Abril: 13 títulos' }),
    )
    await expect(
      canvas.getByRole('list', { name: 'Abril: 13 títulos' }),
    ).toBeVisible()
    await userEvent.click(canvas.getByRole('button', { name: '187 filmes' }))
    await expect(canvas.getByRole('list', { name: '187 filmes' })).toBeVisible()
    await expect(smallTargets(page)).toEqual([])
    await userEvent.click(
      canvas.getByRole('button', { name: STATS_PAGE.allOf('187 filmes') }),
    )
    await expect(
      await within(document.body).findByRole('dialog', { name: '187 filmes' }),
    ).toBeVisible()
  },
}

/** A year: its days, and the kind stays as she changes it. */
export const Ano: StoryObj<typeof StatsScreen> = {
  args: {
    kind: 'anime',
    page: {
      ...BRUNO_STATS,
      stats: {
        ...BRUNO_STATS.stats,
        period: { year: 2025 },
        tabs: { ...BRUNO_STATS.stats.tabs, years: [2023, 2024, 2025, 2026] },
      },
      opening: MANY_TITLES('anime', 2025),
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const years = canvas.getByRole('navigation', { name: STATS_PAGE.years })
    await expect(
      within(years).getByRole('link', { name: '2024' }),
    ).toHaveAttribute('href', '/pessoas/bruno/estatisticas?ano=2024&tipo=anime')
    await userEvent.click(await canvas.findByRole('radio', { name: 'Dias' }))
    await expect(
      canvas.getByRole('button', { name: '16 de novembro: 4 animes' }),
    ).toHaveAttribute('aria-pressed', 'true')
  },
}

export const Pouco: StoryObj<typeof StatsScreen> = {
  args: { page: { ...BRUNO_STATS, opening: FEW_TITLES } },
}
