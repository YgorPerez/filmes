// The filter sheet's groups as a plain form, for the page with no script
// (#989, map #985): include and exclude are two fields per group.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { FilterFields } from './filter-fields'
import { SAMPLE_GROUPS } from './sample-films'
import { dark, light } from './theme-decorators'

const meta = {
  title: 'Design system/Filter fields',
  parameters: { axe: true, tapTargets: true },
  component: FilterFields,
  args: {
    groups: SAMPLE_GROUPS,
    filters: { genre: { Drama: 'include', Terror: 'exclude' } },
    nameOf: (group: string, side: 'include' | 'exclude') =>
      side === 'include' ? group : `sem-${group}`,
  },
  decorators: [
    light,
    (Story) => (
      <form method="get" action="#">
        <Story />
      </form>
    ),
  ],
} satisfies Meta<typeof FilterFields>

export default meta

type Story = StoryObj<typeof meta>

/** What is on comes checked, in its two fields. */
export const WithFilters: Story = {
  play: async ({ canvasElement }) => {
    const form = canvasElement.querySelector('form')
    if (form === null) throw new Error('no form')
    const sent = new URLSearchParams(
      [...new FormData(form)].map(([k, v]) => [
        k,
        typeof v === 'string' ? v : v.name,
      ]),
    ).toString()
    await expect(sent).toBe('genre=Drama&sem-genre=Terror')
    await expect(
      within(canvasElement).getByRole('checkbox', { name: 'Excluir Terror' }),
    ).toBeChecked()
  },
}

export const WithFiltersDark: Story = { decorators: [dark] }
