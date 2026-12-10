// The tab landings (#987): what lives under Explorar, Amigos and Você, and
// the end of Hoje. Every row is one tap to its screen.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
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
    await expect(page.getByRole('link', { name: /^Notas/ })).toHaveAttribute(
      'href',
      '/meu-gosto/notas',
    )
    await expect(page.queryByRole('link', { name: /^Operações/ })).toBeNull()
    await expect(page.getByRole('button', { name: 'Sair' })).toBeVisible()
    // The landing is the page's one `main` (#1060).
    await expect(page.getAllByRole('main')).toHaveLength(1)
    // Each place once (#1230): what Meu gosto holds (Programas,
    // the Trakt) has no row of its own; eleven rows, not sixteen.
    await expect(page.queryByRole('link', { name: /^Programas/u })).toBeNull()
    await expect(page.queryByRole('link', { name: /^Ajustes/u })).toBeNull()
    await expect(
      page
        .getAllByRole('link', { name: /Trakt/u })
        .map((link) => link.getAttribute('href')),
    ).toEqual(['/meu-gosto/importar'])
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
    ).toHaveLength(11)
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

export const Friends: Story = {
  render: () => <FriendsLanding handle="bruno" />,
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('heading', { level: 1, name: 'Amigos' }),
    ).toBeVisible()
    await expect(page.getAllByRole('main')).toHaveLength(1)
    await expect(
      page.getByRole('searchbox', { name: 'Encontrar pessoas' }),
    ).toBeVisible()
    await expect(page.getByRole('link', { name: /^Seguindo/ })).toHaveAttribute(
      'href',
      '/u/bruno/seguindo',
    )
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
