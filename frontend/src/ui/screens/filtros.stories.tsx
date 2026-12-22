import type { Meta, StoryObj } from '@storybook/react-vite'
import { openFilters } from '@filmes/finder/filter-navigation'
import { fn } from 'storybook/test'
import { FilterPages } from '../ds/filter-pages'
import { SAMPLE_GROUPS } from '../ds/theme-decorators'
import { onScreen } from './screen.fixture'

// Explorar's filters on the web (spec #2709 D7, #2717): the facets' screen,
// each with what it has on, and the count in the foot. The phone's and the
// TV's are in `packages/finder/filter-screens.stories.tsx`. A wide window
// opens the same groups in the side sheet (`FilterSheet`) instead.

export default {
  title: 'Screens/Filtros',
  component: FilterPages,
  ...onScreen('/explorar'),
  args: {
    navigation: openFilters(),
    onNavigate: fn(),
    groups: SAMPLE_GROUPS,
    filters: { genre: { Drama: 'include', Terror: 'exclude' } },
    onChange: fn(),
    resultCount: 1284,
    onApply: fn(),
    toggle: true,
  },
} satisfies Meta<typeof FilterPages>

export const Web: StoryObj<typeof FilterPages> = {}
