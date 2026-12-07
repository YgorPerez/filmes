// The Retrospectiva of a Casa or a group (#625): a Casa's full year, a
// group's thin one, an empty one, the engine out, a year not offered yet
// (#927), and the links to the years on offer.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { householdYearInReviewPath } from '#/content/paths'
import { ReviewYears } from './group-stats'
import { GroupYearInReviewScreen } from './group-year-in-review'
import {
  CASA_YEAR,
  EMPTY_YEAR,
  GROUP_YEAR,
} from './group-year-in-review.fixture'

const meta = {
  component: GroupYearInReviewScreen,
  parameters: { layout: 'fullscreen', axe: true },
  args: {
    target: { household: 'casa-do-volei' },
    year: 2025,
    page: CASA_YEAR,
  },
} satisfies Meta<typeof GroupYearInReviewScreen>

export default meta

type Story = StoryObj<typeof meta>

export const HouseholdYear: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const divided = within(
      canvas.getByRole('region', { name: 'O filme que mais dividiu' }),
    )
    await expect(
      divided.getByRole('link', { name: 'Pequenos Milagres' }),
    ).toBeVisible()
  },
}

export const GroupYear: Story = {
  args: { target: { people: ['bruno', 'iara'] }, page: GROUP_YEAR },
}

export const Empty: Story = { args: { page: EMPTY_YEAR } }

export const Unavailable: Story = { args: { page: null } }

export const NotOfferedYet: Story = {
  args: {
    year: 2026,
    page: {
      soon: true,
      household: 'Casa do Vôlei',
      people: [{ slug: 'bruno', name: 'Bruno' }],
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('heading', { name: 'Ainda pouco em 2026' }),
    ).toBeVisible()
  },
}

export const Years: Story = {
  render: () => (
    <ReviewYears
      years={[2026, 2025]}
      pathOf={(year) => householdYearInReviewPath('casa-do-volei', year)}
    />
  ),
}
