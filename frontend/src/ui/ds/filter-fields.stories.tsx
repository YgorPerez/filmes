// The filter sheet's groups as a plain form, for the page with no script
// (#989, map #985): each value a three-way radio drawn as the tri-chip
// (#1294).
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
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
    nameOf: (group: string) => `${group}~`,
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

/** What is on comes checked; a value never touched sends nothing, and
 * the name brings a value back to "tanto faz". */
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
    await expect(sent).toBe('genre%7EDrama=so&genre%7ETerror=sem')
    const page = within(canvasElement)
    await expect(
      page.getByRole('radio', { name: 'Excluir Terror' }),
    ).toBeChecked()
    // The name is the way back to "tanto faz": its label takes the tap.
    const any = page.getByRole('radio', { name: 'Tanto faz Terror' })
    const label = any.closest('label')
    if (label === null) throw new Error('no label')
    await userEvent.click(label)
    await expect(any).toBeChecked()
  },
}

export const WithFiltersDark: Story = { decorators: [dark] }
