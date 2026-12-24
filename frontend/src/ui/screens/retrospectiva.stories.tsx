import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { GroupYearInReviewScreen } from '../stats-group'
import { GROUP_REVIEW } from './people-stats-samples.fixture'
import { onScreen } from './screen.fixture'

// `/estatisticas/retrospectiva/2025?p=bruno,iara`, the Retrospectiva of
// Bruno and Iara's 2025 together (#625).

export default {
  title: 'Screens/Retrospectiva',
  component: GroupYearInReviewScreen,
  ...onScreen('/estatisticas/retrospectiva/2025?p=bruno,iara'),
  args: {
    target: { people: ['bruno', 'iara'] },
    year: 2025,
    page: GROUP_REVIEW,
  },
} satisfies Meta<typeof GroupYearInReviewScreen>

/** No Compartilhar: the address names Pessoas whoever gets it may not see
 * (#2835). The story starts where the title does. */
export const Web: StoryObj<typeof GroupYearInReviewScreen> = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.queryByRole('button', { name: 'Compartilhar' }),
    ).toBeNull()
    // The years of the same Pessoas (#3325).
    const years = canvas.getByRole('navigation', { name: 'Período' })
    await expect(
      within(years).getByRole('link', { name: '2024' }),
    ).toHaveAttribute('href', '/estatisticas/retrospectiva/2024?p=bruno,iara')
    const left = (element: Element) => element.getBoundingClientRect().left
    await expect(
      left(
        canvas.getByRole('region', { name: 'O título de que mais gostaram' }),
      ),
    ).toBe(left(canvas.getByRole('heading', { level: 1 })))
  },
}

/** A year not offered yet. */
export const Soon: StoryObj<typeof GroupYearInReviewScreen> = {
  args: {
    year: 2026,
    page: { soon: true, household: null, people: GROUP_REVIEW.people },
  },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).queryByRole('navigation', { name: 'Período' }),
    ).toBeNull()
  },
}
