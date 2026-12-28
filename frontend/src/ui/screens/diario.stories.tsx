import type { Meta, StoryObj } from '@storybook/react-vite'
import { diaryEntries } from '../../../../packages/finder/story-diary'
import { diaryFits } from '../../../../packages/finder/story-diary-fit'
import { expect, fn, screen, userEvent, within } from 'storybook/test'
import { DiaryScreen } from '../diary'
import type { HistoryCard } from '#/platform/lists'
import { choosePosterSize } from '../poster-grid'
import { onScreen } from './screen.fixture'

// `/diario`, Bruno's Diário (#2983): every watch as a poster, by month, from the app, his imports and a Sessão, then
// the ones without a day.

const cards = (count: number, undated?: number): readonly HistoryCard[] =>
  diaryEntries(count, undated).map((entry) => ({
    ...entry,
    originalTitle: entry.originalTitle ?? null,
    recorded: entry.day ?? '2026-01-04',
    source: { kind: entry.source.kind, name: '', session: null },
    facts: [],
  })) as readonly HistoryCard[]

export default {
  title: 'Screens/Diario',
  component: DiaryScreen,
  ...onScreen('/diario'),
  args: {
    diary: {
      items: cards(34),
      counts: { films: 48, viewings: 69, shows: 3 },
      kinds: ['film', 'show', 'anime'],
      more: false,
    },
    onPosted: fn(),
    onNoticeSeen: fn(),
  },
} satisfies Meta<typeof DiaryScreen>

type Story = StoryObj<typeof DiaryScreen>

export const Web: Story = { play: () => diaryFits() }

/** The smallest posters she can choose (#3180): the Nota, "4,5" too, on the poster and the day under it. */
export const SmallPosters: Story = {
  beforeEach: () => {
    choosePosterSize('small')
    return () => choosePosterSize('medium')
  },
  play: () => diaryFits(),
}

/** The same with the browser's font at twice its size. */
export const LargeText: Story = {
  ...SmallPosters,
  beforeEach: () => {
    choosePosterSize('small')
    document.documentElement.style.fontSize = '200%'
    return () => {
      choosePosterSize('medium')
      document.documentElement.style.fontSize = ''
    }
  },
}

const entryButton = (canvasElement: HTMLElement, name: RegExp) =>
  within(canvasElement).findByRole('button', { name })

/** An entry of the app: its day, Nota and what she wrote, with Editar and Apagar; Apagar asks first, and the two keep
 * their one row. */
export const Entry: Story = {
  play: async ({ canvasElement }) => {
    await userEvent.click(
      await entryButton(
        canvasElement,
        /^O Farol de Areia \(2012\), Suna no Tōdai, 19 nov/,
      ),
    )
    const sheet = within(await screen.findByRole('dialog'))
    await expect(await sheet.findByText('no Finder')).toBeVisible()
    await expect(
      sheet.queryByRole('button', { name: 'Sim, apagar' }),
    ).toBeNull()
    await userEvent.click(sheet.getByRole('button', { name: 'Apagar' }))
    await sheet.findByRole('button', { name: 'Sim, apagar' })
    const top = (name: string) =>
      sheet.getByRole('button', { name }).getBoundingClientRect().top
    await expect(top('Apagar')).toBe(top('Editar'))
  },
}

/** An import's entry says where to change it. */
export const Imported: Story = {
  play: async ({ canvasElement }) => {
    await userEvent.click(
      await entryButton(canvasElement, /^Cais \(2008\), 13/),
    )
    const sheet = within(await screen.findByRole('dialog'))
    await expect(
      await sheet.findByText('Veio do Letterboxd: mude lá.'),
    ).toBeVisible()
    await expect(sheet.queryByRole('button', { name: 'Editar' })).toBeNull()
  },
}

export const Empty: Story = {
  args: {
    diary: {
      items: [],
      counts: { films: 0, viewings: 0, shows: 0 },
      kinds: [],
      more: false,
    },
  },
}

/** Years of entries: what is far from the screen is not drawn. */
export const Thousand: Story = {
  args: {
    diary: {
      items: cards(1000, 40),
      counts: { films: 1013, viewings: 1040, shows: 21 },
      kinds: ['film', 'show', 'anime'],
      more: false,
    },
  },
}
