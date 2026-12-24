import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { GroupYearInReviewScreen } from '../stats-group'
import { HOUSEHOLD_REVIEW } from './people-stats-samples.fixture'
import { onScreen } from './screen.fixture'

// `/casas/casa-do-bruno/retrospectiva/2025`, the Casa do Bruno's
// Retrospectiva of 2025 (#625), from the Casa's page.

export default {
  title: 'Screens/CasaRetrospectiva',
  component: GroupYearInReviewScreen,
  ...onScreen('/casas/casa-do-bruno/retrospectiva/2025'),
  args: {
    target: { household: 'casa-do-bruno' },
    year: 2025,
    page: HOUSEHOLD_REVIEW,
  },
} satisfies Meta<typeof GroupYearInReviewScreen>

/** The open years first, the one shown chosen, then Compartilhar (#3325). */
export const Web: StoryObj<typeof GroupYearInReviewScreen> = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const years = canvas.getByRole('navigation', { name: 'Período' })
    await expect(
      within(years)
        .getAllByRole('link')
        .map((link) => [
          link.textContent,
          link.getAttribute('href'),
          link.getAttribute('aria-current'),
        ]),
    ).toEqual([
      ['2025', '/casas/casa-do-bruno/retrospectiva/2025', 'page'],
      ['2024', '/casas/casa-do-bruno/retrospectiva/2024', null],
    ])
    await expect(
      years.compareDocumentPosition(
        await canvas.findByRole('button', { name: 'Compartilhar' }),
      ),
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    // A Casa's has no kinds.
    await expect(
      canvas.queryByRole('navigation', { name: 'O que contar' }),
    ).toBeNull()
  },
}

/** One open year is no choice. */
export const SingleYear: StoryObj<typeof GroupYearInReviewScreen> = {
  args: { page: { ...HOUSEHOLD_REVIEW, reviewYears: [2025] } },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).queryByRole('navigation', { name: 'Período' }),
    ).toBeNull()
  },
}

/** A year without Sessões still leads to the others. */
export const Empty: StoryObj<typeof GroupYearInReviewScreen> = {
  args: {
    year: 2023,
    page: {
      ...HOUSEHOLD_REVIEW,
      review: { ...HOUSEHOLD_REVIEW.review, year: 2023, sessions: 0 },
    },
  },
}
