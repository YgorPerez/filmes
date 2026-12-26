import { FILTER_HINTS } from '@filmes/finder/filter-layout'
import { useState } from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { clearAll } from '@filmes/finder/filter-facets'
import { EXPLORE_FILTERS } from '@filmes/finder/filter-layout'
import { openFilters } from '@filmes/finder/filter-navigation'
import { expect, fn, userEvent, waitFor, within } from 'storybook/test'
import { FilterLine } from './filter-line'
import { FilterPageBody } from './filter-page'
import { FilterPanel, type FilterPanelProps } from './filter-panel'
import {
  FILTER_GROUPS,
  FILTER_NAMES,
  findSample,
  MANY_ON,
  readSampleTags,
} from './filter-samples.fixture'
import { dark, light } from './theme-decorators'

// Filtros' pieces (#3176): the panel in the room's two lights, a line and a
// page. The whole of it with nothing on and with many is `Screens/Filtros`.

/** The panel with its draft and its pages. */
function Live(props: FilterPanelProps) {
  const [filters, setFilters] = useState(props.filters)
  const [navigation, onNavigate] = useState(props.navigation)
  return (
    <FilterPanel
      {...props}
      filters={filters}
      navigation={navigation}
      onNavigate={onNavigate}
      onChange={setFilters}
      onClear={
        Object.keys(filters).length > 0
          ? () => setFilters(clearAll(filters))
          : undefined
      }
    />
  )
}

export default {
  title: 'Design system/Filter panel',
  parameters: { axe: true, tapTargets: true },
  component: FilterPanel,
  render: (args) => <Live {...args} />,
  args: {
    layout: EXPLORE_FILTERS,
    groups: FILTER_GROUPS,
    opened: {},
    filters: {},
    found: FILTER_NAMES,
    navigation: openFilters(),
    onNavigate: fn(),
    onChange: fn(),
    find: findSample,
    readTags: readSampleTags,
    explain: true,
    result: { words: 'Ver 1.284 títulos', empty: false },
    onApply: fn(),
  },
  decorators: [light],
} satisfies Meta<typeof FilterPanel>

type Story = StoryObj<typeof FilterPanel>

const panel = () => within(within(document.body).getByRole('dialog'))

const top = (element: Element) => element.getBoundingClientRect().top

/** Nothing on: one line of chips each on the phone, two at most from the
 * desktop's width, and no chip moves as she taps. */
export const NothingOn: Story = {
  play: async () => {
    const chips = () =>
      within(panel().getByRole('region', { name: 'Gênero' }))
        .getAllByRole('button')
        .slice(1)
    const places = () =>
      chips().map((chip) => [chip.textContent?.split(',')[0], top(chip)].join())
    const before = places()
    const lines = new Set(chips().map(top)).size
    await expect(lines).toBe(window.innerWidth < 900 ? 1 : 2)
    await expect(panel().getByRole('button', { name: 'Limpar' })).toBeDisabled()
    const drama = () => panel().getByRole('button', { name: /^Drama/ })
    await userEvent.click(drama())
    await userEvent.click(drama())
    await expect(drama()).toHaveAccessibleName(/, excluído$/)
    await expect(places()).toEqual(before)
  },
}

/** Something on in every line and row: a genre far down its list comes
 * first, and each row says what it has. */
export const ManyOn: Story = {
  args: { opened: MANY_ON, filters: MANY_ON, explain: false },
  play: async () => {
    const genres = within(panel().getByRole('region', { name: 'Gênero' }))
    await expect(
      genres.getByRole('button', { name: /^Faroeste\s*, incluído$/ }),
    ).toBeVisible()
    await expect(
      panel().getByRole('button', { name: /^Prêmios e listas/ }),
    ).toHaveAccessibleName(/Palma de Ouro/)
  },
}

export const ManyOnDark: Story = { args: ManyOn.args, decorators: [dark] }

/** A row's page: its filters under a heading each, and one search. */
export const Page: Story = {
  args: { ...ManyOn.args, navigation: openFilters('com') },
}

/** While the count is on its way, its skeleton holds the button. */
export const Counting: Story = { args: { result: null } }

export const NoneLeft: Story = {
  args: { result: { words: 'Nenhum título com esses filtros', empty: true } },
}

/** A line on its own: Ver todos when it hides something. */
export const Line: Story = {
  render: () => (
    <FilterLine
      title="Ano"
      values={['Este ano', 'Anos 2020', 'Anos 2010'].map((label) => ({
        value: label,
        label,
        state: 'none',
      }))}
      opened={new Set()}
      onTap={fn()}
    />
  ),
}

/** Every tag in its group (#3371): the most used first, more of a group with
 * a tap, and the keyboard goes on from the first that came. */
export const PageOfTags: Story = {
  args: { navigation: openFilters('tag') },
  play: async () => {
    const more = await panel().findByRole('button', {
      name: 'Ver mais 7, Temas',
    })
    await userEvent.click(more)
    const first = await panel().findByRole('button', { name: 'morte' })
    await waitFor(() => expect(first).toHaveFocus())
  },
}

/** "Só com todas elas" (#3843), over the tags: one tap on, one off, and no
 * chip changes place. */
export const PageOfTagsEveryOne: Story = {
  args: {
    hints: FILTER_HINTS,
    navigation: openFilters('tag'),
    opened: { tag: 'psicologia,morte' },
    filters: { tag: 'psicologia,morte' },
  },
  play: async () => {
    const first = await panel().findByRole('button', { name: /^morte/ })
    const place = top(first)
    const every = () =>
      panel().getByRole('button', { name: /^Só com todas elas/ })
    await userEvent.click(every())
    await expect(every()).toHaveAccessibleName(/, incluído$/)
    await expect(top(first)).toBe(place)
  },
}

/** A group's next tags on their way: the button that asked keeps the focus
 * until they come. */
export const PageOfTagsMoreLoading: Story = {
  args: {
    navigation: openFilters('tag'),
    readTags: (filters, asked) =>
      asked.group
        ? new Promise(() => undefined)
        : readSampleTags(filters, asked),
  },
  play: async () => {
    const more = await panel().findByRole('button', {
      name: 'Ver mais 7, Temas',
    })
    await userEvent.click(more)
    await waitFor(() =>
      expect(document.querySelector('[data-searching]')).not.toBeNull(),
    )
    await expect(more).toHaveFocus()
  },
}

/** The groups on their way. */
export const PageOfTagsLoading: Story = {
  args: {
    navigation: openFilters('tag'),
    readTags: () => new Promise(() => undefined),
  },
}

/** País and Idioma apart, each with its common ones first; Ver todos brings
 * every letter, and the focus goes to the first (#3372). */
export const PageOfOrigin: Story = {
  args: { navigation: openFilters('pais') },
  play: async () => {
    await userEvent.click(
      panel().getByRole('button', { name: 'Ver todos 42, País' }),
    )
    await waitFor(() =>
      expect(panel().getByRole('group', { name: 'País, A' })).toContainElement(
        document.activeElement as HTMLElement,
      ),
    )
  },
}

/** The language's name, by one of its variants. */
export const PageFindsVariant: Story = {
  args: { navigation: openFilters('pais') },
  play: async () => {
    await userEvent.type(
      panel().getByRole('searchbox', { name: 'Buscar país ou idioma' }),
      'americano',
    )
    await expect(panel().getByRole('button', { name: 'inglês' })).toBeVisible()
  },
}

/** A page's own search with nothing to show. */
export const PageFindsNothing: Story = {
  render: (args) => (
    <FilterPageBody
      page={{
        key: 'tag',
        title: 'Tags',
        search: 'Buscar tag',
        groups: FILTER_GROUPS.filter(({ key }) => key === 'tag'),
      }}
      filters={{}}
      found={[]}
      hints={{}}
      find={args.find}
      onTap={fn()}
    />
  ),
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await userEvent.type(page.getByRole('searchbox'), 'xyz')
    await expect(
      await page.findByText('Nada encontrado com “xyz”.'),
    ).toBeVisible()
  },
}

/** A search on its way: the shapes of chips from the first letter, where the
 * answer comes. */
export const PageSearching: Story = {
  args: {
    navigation: openFilters('com'),
    find: () => new Promise(() => undefined),
  },
  play: async () => {
    await userEvent.type(panel().getByRole('searchbox'), 'fern')
    await expect(panel().getByText('Buscando…')).toBeInTheDocument()
  },
}
