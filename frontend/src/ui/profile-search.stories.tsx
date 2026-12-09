// The people search of `/feed` (#929): the form alone above a Feed with
// items, always open (#993); a search with what it found (one she follows); a search
// that found no one, and one too short; and the empty Feed's suggestions
// from her Sessões and Casas.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { PROFILE_SEARCH } from './follow.copy'
import { ProfileSearch } from './profile-search'

const meta = {
  component: ProfileSearch,
  args: { query: '', results: [], suggestions: [], suggest: false },
} satisfies Meta<typeof ProfileSearch>

export default meta

type Story = StoryObj<typeof meta>

/** Above a Feed with items: only the box, always open (#993). */
export const Box: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('region', { name: PROFILE_SEARCH.title }),
    ).toBeVisible()
    await expect(page.getByLabelText(PROFILE_SEARCH.label)).toBeVisible()
  },
}

export const Found: Story = {
  args: {
    query: 'ar',
    results: [
      { handle: 'arantes', name: 'Carla Arantes', following: true },
      { handle: 'araujo', name: 'Beto Araújo', following: false },
    ],
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.getByLabelText(PROFILE_SEARCH.label)).toHaveValue('ar')
    await expect(
      page.getByRole('link', { name: /^Beto Araújo/ }),
    ).toHaveAttribute('href', '/u/araujo')
    // Each Perfil found is a link; only the one she follows says so.
    const list = page.getByRole('list', { name: PROFILE_SEARCH.results })
    await expect(
      within(list)
        .getAllByRole('link')
        .map((a) => a.getAttribute('href')),
    ).toEqual(['/u/arantes', '/u/araujo'])
    await expect(
      within(list).getAllByText(PROFILE_SEARCH.following),
    ).toHaveLength(1)
  },
}

export const NoOne: Story = {
  args: { query: 'zeca' },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(PROFILE_SEARCH.none('zeca')),
    ).toBeVisible()
  },
}

export const TooShort: Story = {
  args: { query: 'z' },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(PROFILE_SEARCH.short),
    ).toBeVisible()
  },
}

export const Suggestions: Story = {
  args: {
    suggest: true,
    suggestions: [
      { handle: 'iara', name: 'Iara', sessions: 3, household: true },
      { handle: 'teo', name: 'Teo', sessions: 1, household: false },
      { handle: 'rosa', name: 'Rosa', sessions: 0, household: true },
    ],
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('heading', { name: PROFILE_SEARCH.suggestions.title }),
    ).toBeVisible()
    await expect(
      page.getByText(
        `${PROFILE_SEARCH.suggestions.sessions(3)} · ${PROFILE_SEARCH.suggestions.household}`,
      ),
    ).toBeVisible()
    await expect(page.getByRole('link', { name: /^Rosa/ })).toHaveAttribute(
      'href',
      '/u/rosa',
    )
    await expect(
      page.getByRole('list', { name: PROFILE_SEARCH.suggestions.title }),
    ).toHaveTextContent(PROFILE_SEARCH.suggestions.sessions(1))
  },
}

/** Above a Feed with items the suggestions stay out, even when there are
 * some: only the box. */
export const NoSuggestionsOverAFeed: Story = {
  args: { suggestions: Suggestions.args!.suggestions!, suggest: false },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.getByRole('searchbox')).toBeVisible()
    await expect(
      page.queryByRole('list', { name: PROFILE_SEARCH.suggestions.title }),
    ).toBeNull()
  },
}
