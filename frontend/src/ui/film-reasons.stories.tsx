import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect } from 'storybook/test'
import { dark } from './ds/theme-decorators'
import { WhyLines } from './film-reasons'
import {
  FILM_PAGE,
  MORE_REASONS,
  REASONS_AGAINST,
  REASONS_FOR,
} from './screens/title-samples.fixture'

// Her reasons on the title page (#3825): three of a side in sight and the
// rest folded, a title only over a side that has one, then her Nota prevista.

const viewer = FILM_PAGE.viewer!
const WILL = 'Por que você vai gostar'
const MAY_NOT = 'Por que você pode não gostar'

const withReasons = (reasons: typeof viewer.reasons) => ({
  viewer: { ...viewer, reasons },
})

const meta = {
  title: 'Title page/Reasons',
  component: WhyLines,
  decorators: [dark],
  parameters: { axe: true, tapTargets: true },
  args: { viewer },
} satisfies Meta<typeof WhyLines>
export default meta
type Story = StoryObj<typeof meta>

export const Three: Story = {
  play: async ({ canvas }) => {
    const list = canvas.getByRole('list', { name: WILL })
    await expect(list.children).toHaveLength(3)
    // The whole reason is one sentence, with no mark beside it.
    await expect(list.children[1]!.textContent).toBe(
      'Você deu 9 a Ponte Aérea (2016); das 1.204 pessoas que deram 8 ou mais a ele, 64% fizeram o mesmo com este.Fonte: MovieLens',
    )
    await expect(canvas.queryByRole('img')).toBeNull()
    await expect(canvas.queryByText(MAY_NOT)).toBeNull()
    await expect(canvas.queryByText(/motivo/)).toBeNull()
  },
}

export const MoreThanThree: Story = {
  args: withReasons([...REASONS_FOR, ...MORE_REASONS, ...REASONS_AGAINST]),
  play: async ({ canvas, userEvent }) => {
    const last = canvas.getByText(/também com Ana Serra/)
    await expect(last).not.toBeVisible()
    await userEvent.click(canvas.getByText('Mais 2 motivos'))
    await expect(last).toBeVisible()
    const against = canvas.getByRole('region', { name: MAY_NOT })
    await expect(against).toHaveTextContent('4,5 abaixo da sua média')
  },
}

export const OnlyAgainst: Story = {
  args: withReasons(REASONS_AGAINST),
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('heading', { name: MAY_NOT })).toBeVisible()
    await expect(canvas.queryByText(WILL)).toBeNull()
  },
}

/** Her Nota prevista has a title of its own. */
export const NoReasons: Story = {
  args: withReasons([]),
  play: async ({ canvas }) => {
    await expect(
      canvas.getAllByRole('heading').map((title) => title.textContent),
    ).toEqual(['Nota prevista'])
  },
}

/** On a title she has seen. */
export const Seen: Story = {
  args: {
    viewer: {
      ...viewer,
      seen: { date: '2026-11-02', source: 'filmes' },
      predicted: null,
      reasons: [...REASONS_FOR, ...REASONS_AGAINST],
    },
  },
}
