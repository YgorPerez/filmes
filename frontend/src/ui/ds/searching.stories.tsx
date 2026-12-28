import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, within } from 'storybook/test'
import type { SearchAnswer, TagAnswer } from '#/platform/people'
import { TagPicker } from '../adjust'
import { CatalogCombobox } from '../catalog-combobox'
import { FilterGroupSection } from './filter-sheet'
import type { FilterState } from './filter-state'
import {
  SearchingChips,
  SearchingHeading,
  SearchingRows,
  SearchingTags,
} from './searching'
import { filmOptions } from '../film-search'

// A search on its way (#3370) in the pickers of O que assistir? and of the Listas: shapes from the first letter, never
// an old answer under new text, and a word for nothing, for no connection and for a text too short. Filtros' own is
// `Design system/Filter panel`.

const never = () => new Promise<never>(() => undefined)

/** One answer for each kind of text; any other never comes. */
const answering =
  <T,>(found: T, none: T, failed: T) =>
  async (text: string): Promise<T> => {
    if (text === 'loop') return found
    if (text === 'nada') return none
    if (text === 'caiu') return failed
    return never()
  }

const searchTags = answering<TagAnswer>(
  {
    query: 'loop',
    found: [{ name: 'time-loop', label: 'loop temporal', sources: [] }],
  },
  { query: 'nada', found: [] },
  { query: 'caiu', refused: 'indisponivel' },
)

const film = {
  id: 'tt9000601',
  title: 'Loop',
  mainTitle: 'Loop',
  brTitle: null,
  originalTitle: null,
  year: 2012,
  directors: ['Lia Couto'],
  votes: 12_000,
}
const catalog = (query: string, films: readonly (typeof film)[]) =>
  ({
    query,
    found: { films, people: [], genres: [], series: [] },
  }) as unknown as SearchAnswer

const searchTitles = answering<SearchAnswer>(
  catalog('loop', [film]),
  catalog('nada', []),
  { query: 'caiu', refused: 'indisponivel' },
)

function Tags() {
  return (
    <TagPicker
      popular={[{ name: 'heist', label: 'assalto', films: 40 }]}
      chips={{ chips: [], add: () => undefined, remove: () => undefined }}
      search={searchTags}
    />
  )
}

/** The people of Parecido com: chips found under the group's field. */
function People() {
  const [filters, setFilters] = useState<FilterState>({})
  return (
    <FilterGroupSection
      group={{
        id: 'people',
        title: 'Diretor ou ator',
        options: [],
        search: {
          label: 'Buscar diretor ou ator',
          find: async (text) => {
            const answer = await searchTags(text)
            if ('refused' in answer) throw new Error(answer.refused)
            return answer.found.map(({ name, label }) => ({
              value: name,
              label: label ?? name,
            }))
          },
        },
      }}
      filters={filters}
      onChange={setFilters}
    />
  )
}

const Titles = () => (
  <CatalogCombobox
    label="Título para a Lista"
    search={searchTitles}
    optionsOf={filmOptions}
    onPick={() => undefined}
  />
)

export default {
  title: 'Design system/Searching',
  parameters: { axe: true, tapTargets: true },
  decorators: [
    (Story) => (
      <div className="min-h-96 max-w-xl bg-canvas p-4 font-ui text-fg">
        <Story />
      </div>
    ),
  ],
} satisfies Meta

/** The shapes alone: chips under their heading, titles and tags. */
export const Shapes: StoryObj = {
  render: () => (
    <div className="flex flex-col gap-6">
      <div>
        <SearchingHeading />
        <div className="flex flex-wrap gap-2">
          <SearchingChips />
        </div>
      </div>
      <SearchingRows />
      <SearchingTags />
    </div>
  ),
}

/** Every state of one search, ending on its way. */
const walks = (
  role: 'searchbox' | 'combobox',
  found: { role: 'button' | 'option'; name: RegExp },
  words: { none: RegExp; failed: RegExp; short: RegExp },
): StoryObj['play'] =>
  async function ({ canvasElement }) {
    const page = within(canvasElement.ownerDocument.body)
    const type = async (text: string) => {
      const field = await page.findByRole(role)
      await userEvent.clear(field)
      await userEvent.type(field, text)
    }
    const shapes = () =>
      canvasElement.ownerDocument.querySelectorAll(
        '[data-searching] [data-slot=skeleton]',
      ).length
    await type('l')
    await expect(shapes()).toBeGreaterThan(0)
    await page.findByText(words.short)
    await expect(shapes()).toBe(0)
    await type('nada')
    await page.findByText(words.none)
    await type('caiu')
    await page.findByText(words.failed)
    await type('loop')
    await page.findByRole(found.role, { name: found.name })
    await expect(shapes()).toBe(0)
    // Back on a text already answered, its answer is there at once.
    await userEvent.type(await page.findByRole(role), 'x{Backspace}')
    await expect(shapes()).toBe(0)
    await expect(
      page.getByRole(found.role, { name: found.name }),
    ).toBeInTheDocument()
    await userEvent.type(await page.findByRole(role), 'x')
    await expect(shapes()).toBeGreaterThan(0)
    await expect(page.queryByRole(found.role, { name: found.name })).toBeNull()
    await expect(page.getByText(/^buscando…$/i)).toBeInTheDocument()
  }

export const Tag: StoryObj = {
  render: () => <Tags />,
  play: walks(
    'searchbox',
    { role: 'button', name: /loop temporal/ },
    {
      none: /^Nenhuma tag com esse nome/,
      failed: /^Não deu para buscar as tags agora/,
      short: /^Digite pelo menos 2 letras/,
    },
  ),
}

export const Person: StoryObj = {
  render: () => <People />,
  play: walks(
    'searchbox',
    { role: 'button', name: /loop temporal/ },
    {
      none: /^Nada encontrado com “nada”/,
      failed: /^Não deu para buscar agora/,
      short: /^Digite pelo menos 2 letras/,
    },
  ),
}

const walksTitles = walks(
  'combobox',
  { role: 'option', name: /Loop/ },
  {
    none: /^Nada no Catálogo com esse nome/,
    failed: /^Não deu para buscar agora/,
    short: /^Escreva pelo menos 2 letras/,
  },
)

export const Title: StoryObj = {
  render: () => <Titles />,
  play: async (context) => {
    await walksTitles?.(context)
    await userEvent.keyboard('{Escape}')
  },
}
