// The tab landings (#987): what lives under Explorar, Amigos and Você, and
// the end of Hoje. Every row is one tap to its screen.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { FeedList } from './feed'
import { FEED_ITEMS } from './feed.fixture'
import { FEED } from './follow.copy'
import { ProfileSearch } from './profile-search'
import {
  ExploreLanding,
  FriendsLanding,
  TodayMore,
  YouLanding,
} from './tab-landings'

const meta = {
  component: YouLanding,
  parameters: { layout: 'fullscreen', axe: true, tapTargets: true },
  args: {
    name: 'Bruno',
    email: 'bruno@example.org',
    handle: 'bruno',
    stats: '/pessoas/bruno/estatisticas',
    admin: false,
    pushFailing: false,
  },
} satisfies Meta<typeof YouLanding>

export default meta

type Story = StoryObj<typeof meta>

/** Você: her name over everything that is hers, and Sair. */
export const You: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('heading', { level: 1, name: 'Bruno' }),
    ).toBeVisible()
    await expect(page.getByText('bruno@example.org')).toBeVisible()
    // One door to her taste (#1456): Meu gosto holds Notas and Importar.
    await expect(
      page.getByRole('link', { name: /^Meu gosto/ }),
    ).toHaveAttribute('href', '/meu-gosto')
    await expect(page.queryByRole('link', { name: /^Notas/ })).toBeNull()
    await expect(page.queryByRole('link', { name: /^Importar/ })).toBeNull()
    await expect(page.queryByRole('link', { name: /^Operações/ })).toBeNull()
    await expect(page.getByRole('button', { name: 'Sair' })).toBeVisible()
    // The landing is the page's one `main` (#1060).
    await expect(page.getAllByRole('main')).toHaveLength(1)
    // Each place once (#1230): what Meu gosto holds (Programas,
    // the Trakt) has no row of its own; nine rows, not sixteen.
    await expect(page.queryByRole('link', { name: /^Programas/u })).toBeNull()
    await expect(page.queryByRole('link', { name: /^Ajustes/u })).toBeNull()
    await expect(page.queryByRole('link', { name: /Trakt/u })).toBeNull()
    // Dados and Conta are pages of their own (#1419).
    await expect(page.getByRole('link', { name: /^Dados/ })).toHaveAttribute(
      'href',
      '/meu-gosto/dados',
    )
    await expect(page.getByRole('link', { name: /^Conta/ })).toHaveAttribute(
      'href',
      '/meu-gosto/conta',
    )
    await expect(
      page.getAllByRole('link').filter((link) => link.closest('li') !== null),
    ).toHaveLength(9)
  },
}

/** An admin sees Operações, saying when the push keeps failing. */
export const YouAdmin: Story = {
  args: { admin: true, pushFailing: true },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('link', { name: /^Operações/ }),
    ).toHaveTextContent('envio falhando')
  },
}

export const Explore: Story = {
  render: () => (
    <ExploreLanding
      search={
        <input
          type="search"
          aria-label="Buscar filmes, séries e pessoas"
          className="min-h-12 w-full rounded-md bg-sunken px-3.5"
        />
      }
      arrivals
    />
  ),
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('heading', { level: 1, name: 'Explorar' }),
    ).toBeVisible()
    await expect(page.getAllByRole('main')).toHaveLength(1)
    await expect(page.getByRole('link', { name: /^Galeria/ })).toHaveAttribute(
      'href',
      '/galeria',
    )
    await expect(page.getByRole('link', { name: /^Chegou/ })).toHaveAttribute(
      'href',
      '/chegou',
    )
    // The search box is the way to Buscar, not a row too (#1419).
    await expect(page.queryByRole('link', { name: /^Buscar/ })).toBeNull()
  },
}

/** Without a Casa that has Serviços, Chegou has nothing to say (#1419). */
export const ExploreWithoutServices: Story = {
  render: () => (
    <ExploreLanding
      search={
        <input
          type="search"
          aria-label="Buscar filmes, séries e pessoas"
          className="min-h-12 w-full rounded-md bg-sunken px-3.5"
        />
      }
      arrivals={false}
    />
  ),
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).queryByRole('link', { name: /^Chegou/ }),
    ).toBeNull()
  },
}

/** Amigos opens on the Feed (#1456), her other places a row over it. */
export const Friends: Story = {
  render: () => (
    <FriendsLanding
      handle="bruno"
      people={
        <ProfileSearch
          action="/amigos"
          query=""
          results={[]}
          suggestions={[]}
          suggest={false}
        />
      }
    >
      <FeedList page={{ items: FEED_ITEMS, next: null }} />
    </FriendsLanding>
  ),
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('heading', { level: 1, name: 'Amigos' }),
    ).toBeVisible()
    await expect(page.getAllByRole('main')).toHaveLength(1)
    await expect(page.getByRole('searchbox')).toBeVisible()
    await expect(page.getByRole('search').getAttribute('action')).toBe(
      '/amigos',
    )
    // The Feed is on the screen, not a row to it.
    await expect(
      page.getByRole('heading', { level: 2, name: FEED.title }),
    ).toBeVisible()
    await expect(page.getByRole('link', { name: 'Caio reviu' })).toBeVisible()
    await expect(page.queryByRole('link', { name: /^Feed/u })).toBeNull()
    const places = within(
      page.getByRole('navigation', { name: 'Mais em Amigos' }),
    )
    await expect(
      places.getAllByRole('link').map((link) => link.getAttribute('href')),
    ).toEqual([
      '/u/bruno/seguindo',
      '/u/bruno/seguidores',
      '/pessoas',
      '/amigos/bloqueados',
    ])
  },
}

/** An empty Feed on Amigos says how to follow someone. */
export const FriendsEmpty: Story = {
  render: () => (
    <FriendsLanding handle="bruno" people={null}>
      <FeedList page={{ items: [], next: null }} />
    </FriendsLanding>
  ),
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('heading', { name: FEED.empty.title }),
    ).toBeVisible()
  },
}

/** The end of Hoje, under the home. */
export const Today: Story = {
  render: () => <TodayMore toTell="/sessoes?filtro=para-contar" />,
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('link', { name: /^Sessões/ }),
    ).toHaveAttribute('href', '/sessoes')
  },
}
