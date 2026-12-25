import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fireEvent, userEvent, within } from 'storybook/test'
import { STATS_LISTS } from '@filmes/finder/stats-lists'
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
    year: 2025,
    page: {
      ...BRUNO_STATS,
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

const listOf = (page: HTMLElement, name: string) =>
  within(page).findByRole('list', { name })

/** Who appears most, by titles and by Nota, and a ring's two sides; the
 * whole list opens the posters of one and comes back. */
export const Listas: StoryObj<typeof StatsScreen> = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement).getByRole('main')
    const canvas = within(page)
    await expect(
      await listOf(
        page,
        'Christopher Nolan: 9 títulos, média 4,3 de 5 estrelas',
      ),
    ).toBeVisible()
    await userEvent.click(canvas.getByRole('button', { name: /^Agnès Varda/ }))
    await expect(
      await listOf(page, 'Agnès Varda: 7 títulos, média 4,1 de 5 estrelas'),
    ).toBeVisible()
    await userEvent.click(canvas.getByRole('button', { name: 'Décadas' }))
    await expect(
      canvas.getByRole('button', { name: 'Anos 2010: 71 títulos' }),
    ).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(
      canvas.getByRole('button', { name: 'Maiores notas do IMDb: 32 de 250' }),
    )
    await expect(
      await listOf(page, 'Maiores notas do IMDb: faltam 218'),
    ).toBeVisible()
    await expect(smallTargets(page)).toEqual([])
    await userEvent.click(
      canvas.getByRole('button', { name: STATS_PAGE.allOf('Diretores') }),
    )
    const sheet = within(
      await within(document.body).findByRole('dialog', { name: 'Diretores' }),
    )
    await userEvent.click(sheet.getByRole('button', { name: /^Agnès Varda/ }))
    await expect(
      await sheet.findByRole('link', { name: STATS_LISTS.gallery }),
    ).toHaveAttribute('href', expect.stringContaining('com=Q2'))
    await userEvent.click(sheet.getByRole('button', { name: STATS_LISTS.back }))
    await expect(
      sheet.getByRole('button', { name: /^Agnès Varda/ }),
    ).toHaveFocus()
  },
}

const TREND = 'Mês a mês'

/** The line of each month (#3494): its file loads once it is on screen, and
 * the table has every number from the start. */
export const MesAMes: StoryObj<typeof StatsScreen> = {
  args: {
    year: 2025,
    page: { ...BRUNO_STATS, opening: MANY_TITLES('all', 2025) },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const table = canvas.getByRole('table', { name: TREND })
    await expect(within(table).getAllByRole('row')).toHaveLength(13)
    await expect(
      within(table).getByRole('row', { name: 'Abril de 2025 12 1 7' }),
    ).toBeInTheDocument()
    await expect(
      canvas.getByText(
        '12 títulos e 5 episódios sem data ficam fora da linha.',
      ),
    ).toBeInTheDocument()

    await expect(canvas.queryByRole('slider')).toBeNull()
    const figure = table.closest('figure')!
    await expect(figure.querySelector('[data-slot=skeleton]')).not.toBeNull()
    canvas.getByRole('heading', { name: TREND }).scrollIntoView()
    const slider = await canvas.findByRole('slider', { name: TREND })
    await expect(figure.querySelector('[data-slot=skeleton]')).toBeNull()
    await expect(slider).toHaveAttribute(
      'aria-valuetext',
      'Dezembro de 2025: 12 filmes, 2 séries e 14 episódios',
    )
    await fireEvent.change(slider, { target: { value: '0' } })
    await expect(
      canvas.getByText('Janeiro de 2025: 6 filmes e 0 séries'),
    ).toBeVisible()
  },
}

/** Everything in one month: no line between two. */
export const Pouco: StoryObj<typeof StatsScreen> = {
  args: { page: { ...BRUNO_STATS, opening: FEW_TITLES } },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).queryByRole('heading', { name: TREND }),
    ).toBeNull()
  },
}
