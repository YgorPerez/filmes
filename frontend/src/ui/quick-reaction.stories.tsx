// The Como foi page (#581): a Presente's Nota in one tap, the answer, a
// refused key and a Session with no film yet.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import farol from './fixture-posters/tt9000101.svg?url'
import { QuickReaction } from './quick-reaction'
import { GUEST_IMPORT } from './guest-link.copy'
import { QUICK_REACTION } from './quick-reaction.copy'

const FILM = {
  state: 'film',
  name: 'Teo',
  film: { id: 'tt9000101', title: 'O Farol de Areia', poster: farol },
  rating: null,
  session: null,
  taste: null,
} as const

const meta = {
  component: QuickReaction,
  args: {
    view: FILM,
    action: '/como-foi/s/teo/enviar',
    chave: '20261120.k',
    change: '/como-foi/s/teo?chave=20261120.k&mudar=1',
  },
  decorators: [
    (Story) => (
      <main className="mx-auto max-w-[640px] px-2xl py-3xl max-[480px]:px-lg">
        <Story />
      </main>
    ),
  ],
} satisfies Meta<typeof QuickReaction>

export default meta

type Story = StoryObj<typeof meta>

/** A Dono has the way to the Session beside what was noted. */
const wayToTheSession = async (canvasElement: HTMLElement) => {
  await expect(
    within(canvasElement)
      .getByRole('link', { name: QUICK_REACTION.session })
      .getAttribute('href'),
  ).toBe('/sessoes/s')
}

/** The ten Notas, wrapping on a phone, and "Não vi". */
export const Unrated: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('heading', { name: 'Como foi O Farol de Areia, Teo?' }),
    ).toBeVisible()
    await expect(
      canvas.getAllByRole('button', { name: /^Nota \d+$/u }),
    ).toHaveLength(10)
    await expect(
      canvas.getByRole('button', { name: QUICK_REACTION.notSeen }),
    ).toBeVisible()
  },
}

/** Her Nota is in, with Mudar and, for a Dono, the Session. */
export const Rated: Story = {
  args: { view: { ...FILM, rating: 8, session: '/sessoes/s' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByRole('status')).toHaveTextContent(
      'Anotado: 8 de 10',
    )
    await expect(
      canvas.getByRole('link', { name: QUICK_REACTION.change }),
    ).toBeVisible()
    await wayToTheSession(canvasElement)
  },
}

/** A guest of the open Session, her Nota in: Traga o seu gosto under it
 * (#1295). */
export const RatedGuest: Story = {
  args: {
    view: {
      ...FILM,
      rating: 8,
      taste: '/participar/importar?sessao=s&chave=k&presente=teo',
    },
  },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('link', { name: GUEST_IMPORT.invite }),
    ).toHaveAttribute(
      'href',
      '/participar/importar?sessao=s&chave=k&presente=teo',
    )
  },
}

/** A tampered or old key. */
export const Expired: Story = {
  args: { view: { state: 'expired' } },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('heading', {
        name: QUICK_REACTION.expired,
      }),
    ).toBeVisible()
    // Not a dead end (#1239): the way to the home.
    await expect(
      within(canvasElement).getByRole('link', {
        name: QUICK_REACTION.expiredHome,
      }),
    ).toHaveAttribute('href', '/')
  },
}

/** No film yet, for someone who is not a Dono: the way back to the Link
 * da Sessão (#939). */
export const NoFilm: Story = {
  args: {
    view: {
      state: 'noFilm',
      tell: null,
      link: '/participar?sessao=s&chave=k&presente=teo',
    },
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('heading', { name: QUICK_REACTION.noFilm }),
    ).toBeVisible()
    await expect(
      page.getByRole('link', { name: QUICK_REACTION.toLink }),
    ).toHaveAttribute('href', '/participar?sessao=s&chave=k&presente=teo')
  },
}

/** No film yet, for a Dono: to Contar como foi. */
export const NoFilmDono: Story = {
  args: { view: { state: 'noFilm', tell: '/sessoes/s/contar', link: null } },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('link', {
        name: QUICK_REACTION.tellLink,
      }),
    ).toHaveAttribute('href', '/sessoes/s/contar')
  },
}
