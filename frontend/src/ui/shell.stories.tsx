// The app shell around a Dono page (#987): the four tabs, at the bottom on
// the phone and at the top from 900px, and, for an admin, the push strip.
import type { PushStatus } from '@filmes/engine'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { BrandBar, OutsideShell } from './outside-shell'
import { AppShell } from './shell'

const FAILING: PushStatus = {
  enabled: true,
  pending: 4,
  failures: 5,
  failingSince: '2026-11-20T10:00:00Z',
  lastError: 'fatal',
  alert: true,
  lastPushedAt: null,
  queued: [],
}

const meta = {
  component: AppShell,
  parameters: { layout: 'fullscreen' },
  args: {
    owner: {
      name: 'Bruno',
      person: 'bruno',
      admin: false,
      email: 'bruno@example.org',
    },
    path: '/',
    alert: null,
    children: <main className="p-2xl">A página do Dono.</main>,
  },
} satisfies Meta<typeof AppShell>

export default meta

type Story = StoryObj<typeof meta>

export const Home: Story = {
  // One bar of four tabs, each with its name, that fits the phone (#987).
  play: async ({ canvasElement }) => {
    const bar = within(canvasElement).getByRole('navigation', {
      name: 'Principal',
    })
    const links = within(bar).getAllByRole('link')
    await expect(links.map((l) => l.textContent)).toEqual([
      'Hoje',
      'Explorar',
      'Amigos',
      'Você',
    ])
    for (const link of links) {
      await expect(link).toBeVisible()
      await expect(link.getBoundingClientRect().right).toBeLessThanOrEqual(
        window.innerWidth,
      )
    }
  },
}

export const Sessions: Story = { args: { path: '/sessoes' } }

/** A screen with its own action bar (Dar notas, Contar, the Cartaz):
 * the one fixed bar at the bottom, so the tabs hide on the phone, and what
 * is focused stops above the bar (#921). */
export const WithActionBar: Story = {
  args: {
    path: '/meu-gosto/notas',
    children: (
      <main className="flex flex-col gap-2xl p-2xl">
        <p className="h-[1200px]">A página do Dono.</p>
        <div
          data-action-bar=""
          className="sticky bottom-0 z-10 rounded-t-panel border-x border-t border-rule bg-surface px-lg pt-sm pb-bar-safe"
        >
          <button type="button" className="min-h-touch">
            Pronto
          </button>
        </div>
      </main>
    ),
  },
  play: async ({ canvasElement }) => {
    // From 900px the tabs are the top bar, and stay.
    const tabs = within(canvasElement).getByRole('navigation', {
      name: 'Principal',
      hidden: true,
    })
    if (window.innerWidth < 900) await expect(tabs).not.toBeVisible()
    else await expect(tabs).toBeVisible()
    await expect(
      getComputedStyle(document.documentElement).scrollPaddingBottom,
    ).not.toBe('auto')
    const room = Number.parseFloat(
      getComputedStyle(document.documentElement).scrollPaddingBottom,
    )
    await expect(room).toBeGreaterThan(40)
  },
}

/** Her Estatísticas: her own Pessoa pages are Você's (#987). */
export const OwnStats: Story = {
  args: { path: '/pessoas/bruno/estatisticas' },
  play: async ({ canvasElement }) => {
    const bar = within(canvasElement).getByRole('navigation', {
      name: 'Principal',
    })
    await expect(
      within(bar).getByRole('link', { current: 'page' }),
    ).toHaveTextContent('Você')
  },
}

export const AdminWithFailingPush: Story = {
  args: {
    owner: {
      name: 'Vera',
      person: 'vera',
      admin: true,
      email: 'vera@example.org',
    },
    alert: FAILING,
  },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('alert')).toBeVisible()
  },
}

/** A public page a visitor reads (the Perfil, #594): "filmes" and Entrar,
 * none of the Dono's tabs nor her avatar. */
export const OutsideWithSignIn: Story = {
  render: () => (
    <OutsideShell signIn>
      <main className="p-2xl">Uma página pública.</main>
    </OutsideShell>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByRole('link', { name: 'Entrar' })).toHaveAttribute(
      'href',
      '/entrar',
    )
    await expect(
      canvas.queryByRole('navigation', { name: 'Principal' }),
    ).toBeNull()
  },
}

/** The bar over a page opened without a Conta (the Session link, #921):
 * "filmes" as a name, no link. */
export const Brand: Story = {
  render: () => (
    <>
      <BrandBar column="max-w-[640px]" />
      <main className="mx-auto max-w-[640px] p-2xl">O Link da Sessão.</main>
    </>
  ),
  play: async ({ canvasElement }) => {
    const banner = within(canvasElement).getByRole('banner')
    await expect(banner).toHaveTextContent('filmes')
    await expect(within(banner).queryByRole('link')).toBeNull()
  },
}
