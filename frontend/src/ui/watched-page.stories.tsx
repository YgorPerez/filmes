// `/u/<handle>/viu/<film>` (#1682): a film of Ana's "Já viu" as Carla sees
// it, with its Curtidas and comments; logged out; on her own page; with
// Sessão nights and no Nota; as an admin; and an Oculto one, as Ana sees it.
import type { Meta, StoryObj } from '@storybook/react-vite'
import type { WatchedMarkPage } from '@filmes/engine'
import { expect, within } from 'storybook/test'
import { dark } from './ds/theme-decorators'
import { MODERATION } from './moderation.copy'
import { REACTIONS } from './reactions.copy'
import { REACTIONS_DATA } from './reactions.fixture'
import { WatchedScreen, WatchedSkeleton } from './watched-page'
import { WATCHED_PAGE } from './watched-page.copy'

const MARK: WatchedMarkPage = {
  film: 'tt9000101',
  title: 'O Farol de Areia',
  year: 2012,
  kind: 'film',
  rating: 9,
  recorded: '2026-11-10',
  nights: [],
  handle: 'ana',
  name: 'Ana',
  target: 'seen:ana.tt9000101',
  hearts: 4,
  comments: 2,
  hearted: true,
}

const COVER =
  'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="2" height="3"><rect width="2" height="3" fill="%23345"/></svg>'

const SEEN_REACTIONS = {
  ...REACTIONS_DATA,
  target: MARK.target,
  comments: REACTIONS_DATA.comments.map((said) => ({
    ...said,
    target: MARK.target,
  })),
}

const meta = {
  component: WatchedScreen,
  parameters: { layout: 'fullscreen' },
  args: {
    mark: MARK,
    cover: COVER,
    viewer: { person: 'carla', admin: false },
    reactions: SEEN_REACTIONS,
  },
} satisfies Meta<typeof WatchedScreen>

export default meta

type Story = StoryObj<typeof meta>

export const Follower: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('heading', { level: 1, name: 'O Farol de Areia' }),
    ).toBeVisible()
    // The way back is her Perfil; the title opens the film's page.
    await expect(
      page.getByRole('link', { name: 'Perfil de Ana' }),
    ).toHaveAttribute('href', '/u/ana')
    await expect(
      page.getByRole('link', { name: 'O Farol de Areia' }),
    ).toHaveAttribute('href', '/filme/tt9000101')
    await expect(page.getByText('Nota 9 de 10')).toBeVisible()
    await expect(
      page.getByRole('button', { name: MODERATION.flag.open }),
    ).toBeVisible()
    await expect(
      page.queryByRole('button', { name: MODERATION.hide.open }),
    ).toBeNull()
    await expect(
      page.getByRole('region', { name: REACTIONS.title }),
    ).toBeVisible()
  },
}

/** Nobody logged in: the title is no link, and nothing to report. */
export const LoggedOut: Story = {
  args: {
    viewer: null,
    reactions: { ...SEEN_REACTIONS, viewer: null, hearted: false },
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.queryByRole('link', { name: 'O Farol de Areia' }),
    ).toBeNull()
    await expect(
      page.queryByRole('button', { name: MODERATION.flag.open }),
    ).toBeNull()
  },
}

/** Her own mark: no Denunciar. */
export const Own: Story = {
  args: {
    viewer: { person: 'ana', admin: false },
    reactions: { ...SEEN_REACTIONS, viewer: 'ana', hearted: false },
  },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).queryByRole('button', {
        name: MODERATION.flag.open,
      }),
    ).toBeNull()
  },
}

/** A series she saw in two Sessões, without a Nota. */
export const Nights: Story = {
  args: {
    mark: {
      ...MARK,
      kind: 'show',
      title: 'Vila Serena',
      rating: null,
      nights: ['2026-11-20', '2026-11-13'],
    },
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.getByText(WATCHED_PAGE.lead('Ana', 'show'))).toBeVisible()
    await expect(page.getByText('Numa Sessão em sex, 20 nov')).toBeVisible()
    await expect(page.queryByText(/Nota/u)).toBeNull()
  },
}

/** A Já visto alone says so. */
export const SeenOnly: Story = {
  args: { mark: { ...MARK, rating: null } },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(WATCHED_PAGE.seen),
    ).toBeVisible()
  },
}

/** An admin has Ocultar too. */
export const Admin: Story = {
  args: { viewer: { person: 'carla', admin: true } },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('button', { name: MODERATION.hide.open }),
    ).toBeVisible()
  },
}

/** Oculto, as Ana sees it: the notice. */
export const Hidden: Story = {
  args: {
    mark: { ...MARK, hidden: { on: '2026-11-22', reason: 'spoiler' } },
    viewer: { person: 'ana', admin: false },
    reactions: { ...SEEN_REACTIONS, viewer: 'ana', hearted: false },
  },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(/Oculto pela moderação/u),
    ).toBeVisible()
  },
}

/** While it loads: the screen's own shape, no spinner. */
export const Loading: Story = {
  render: () => <WatchedSkeleton />,
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelector('[aria-busy]')).toBeTruthy()
  },
}

export const Dark: Story = { decorators: [dark] }
