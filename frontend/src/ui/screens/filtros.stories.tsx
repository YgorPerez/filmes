import type { Meta, StoryObj } from '@storybook/react-vite'
import { RELEASE_FILTERS } from '@filmes/finder/filter-layout'
import { fn } from 'storybook/test'
import {
  ANIME_GROUPS,
  FILTER_GROUPS,
  FILTER_NAMES,
  findSample,
  MANY_ON,
} from '../ds/filter-samples.fixture'
import { FiltersPanel } from '../filter-panel'
import { onScreen } from './screen.fixture'

// Filtros on the site (#3176, D23 of spec #3166): the whole screen on a phone, a box from 900px. The phone app's and
// the TV's are in `packages/finder/filter-screens.stories.tsx`.

const count = async () => 1284

export default {
  title: 'Screens/Filtros',
  component: FiltersPanel,
  ...onScreen('/explorar'),
  args: {
    groups: FILTER_GROUPS,
    initial: {},
    names: () => FILTER_NAMES,
    count,
    words: () => 'Ver 1.284 títulos',
    find: findSample,
    onApply: fn(),
  },
} satisfies Meta<typeof FiltersPanel>

type Story = StoryObj<typeof FiltersPanel>

export const Web: Story = {}

export const ManyOn: Story = { args: { initial: MANY_ON } }

export const Genres: Story = { args: { initial: MANY_ON, start: 'genero' } }

/** Anime: with what only an anime has. */
export const Anime: Story = { args: { groups: ANIME_GROUPS } }

export const AwardsAndLists: Story = {
  args: { initial: MANY_ON, start: 'premio' },
}

/** Lançamentos: only its own filters. */
export const Releases: Story = {
  args: {
    layout: RELEASE_FILTERS,
    initial: { genero: 'Drama', visto: 'nao' },
    groups: [
      {
        key: 'visto',
        title: 'Já vi',
        options: [
          { value: 'sim', label: 'Já vi' },
          { value: 'nao', label: 'Não vi' },
        ],
      },
      ...FILTER_GROUPS.filter(({ key }) => key === 'genero').map((genres) => ({
        ...genres,
        exclude: undefined,
        many: true,
      })),
      {
        key: 'onde',
        title: 'Onde assistir',
        many: true,
        options: [
          { value: 'cinema', label: 'No cinema' },
          { value: '8', label: 'Netflix' },
          { value: '119', label: 'Prime Video' },
        ],
      },
      {
        key: 'lista',
        title: 'Listas',
        options: [{ value: 'sim', label: 'Na minha lista' }],
      },
    ],
  },
}
