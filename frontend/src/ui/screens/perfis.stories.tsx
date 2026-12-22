import type { Meta, StoryObj } from '@storybook/react-vite'
import { forgetLastViewers } from '@filmes/finder/web-discovery'
import { SharedHouseholdPage } from '../shared-household'
import { onScreen } from './screen.fixture'
import {
  explored,
  FILM,
  HOME,
  LOCKED,
  PICKER,
  SHOW_OPEN,
} from './shared-household.fixture'

// `/perfis`, a Casa open on a shared screen (#1950). `Web` is "Quem está
// assistindo?", each profile's face, Iara's under a PIN; the others are the
// rest of the page: the Casa's login, the PIN, and Bruno's home, Explorar,
// a film and a Série de TV. The page brings its own bar.

/** The page as its address reads it, with the ask its loader makes of it. */
function at(address: { pessoa?: string; explorar?: string; filme?: string }) {
  const { pessoa = '', explorar, filme } = address
  return {
    search: { sessao: '', ...address, pessoa },
    ask: { person: pessoa, session: '', explore: explorar, film: filme },
  }
}

const screen = onScreen('/perfis', 'none')

export default {
  title: 'Screens/Perfis',
  component: SharedHouseholdPage,
  ...screen,
  // Elenco's row drags with Embla, which must not arrive in a later story.
  loaders: [...screen.loaders, () => import('../shadcn/embla')],
  // Each story opens in a browser that has picked nobody.
  beforeEach: forgetLastViewers,
  args: { data: PICKER, ...at({}) },
} satisfies Meta<typeof SharedHouseholdPage>

type Story = StoryObj<typeof SharedHouseholdPage>

export const Web: Story = {}

export const WebLogin: Story = { args: { data: null } }

export const WebUnlock: Story = {
  args: { data: LOCKED, ...at({ pessoa: 'iara' }) },
}

export const WebHome: Story = {
  args: { data: HOME, ...at({ pessoa: 'bruno' }) },
}

const explore = (
  filters: Record<string, string>,
  answer?: Parameters<typeof explored>[1],
): Story => ({
  args: {
    data: explored(filters, answer),
    ...at({
      pessoa: 'bruno',
      explorar: new URLSearchParams(filters).toString() || 'todos',
    }),
  },
})

export const WebExplore: Story = explore({
  genero: 'Drama',
  ordem: 'prevista',
})

/** With Iara: who watches is a chip, and a group has no order. */
export const WebExploreGroup: Story = explore({ grupo: 'iara' })

export const WebExploreEmpty: Story = explore(
  { q: 'farol', genero: 'Horror' },
  { films: [], total: 0 },
)

export const WebFilm: Story = {
  args: { data: FILM, ...at({ pessoa: 'bruno', filme: 'tt9000101' }) },
}

export const WebShow: Story = {
  args: { data: SHOW_OPEN, ...at({ pessoa: 'bruno', filme: 'tt9000701' }) },
}
