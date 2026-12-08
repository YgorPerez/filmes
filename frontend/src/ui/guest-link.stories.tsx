// A guest on the Link da Sessão (#399): "Não estou na lista" under the
// names, the invite on her film list, and the page that brings her
// Letterboxd or Trakt.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { GuestImport, GuestJoin, GuestTasteInvite } from './guest-link'
import { GUEST_IMPORT, GUEST_JOIN } from './guest-link.copy'
import { LinkFilms, LinkPicker } from './session-link'
import { VIEW } from './session-link.fixture'

const ACTION = '/participar/importar/enviar?sessao=s&chave=k&presente=marina'
const BACK = '/participar?sessao=s&chave=k&presente=marina'

const meta = {
  component: GuestImport,
  args: { guest: true, action: ACTION, back: BACK },
} satisfies Meta<typeof GuestImport>

export default meta

type Story = StoryObj<typeof meta>

/** The names, then "Não estou na lista", folded until tapped. */
export const Join: Story = {
  render: () => (
    <div className="flex flex-col gap-xl">
      <LinkPicker
        view={{ ...VIEW, selected: null, films: [] }}
        hrefFor={(person) => `/participar?presente=${person}`}
      />
      <GuestJoin session="s" token="k" owner="Bruno" />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByText(GUEST_JOIN.open))
    await expect(canvas.getByLabelText(/Seu nome/u)).toBeVisible()
    await expect(
      canvas.getByRole('button', { name: GUEST_JOIN.join }),
    ).toBeVisible()
  },
}

/** Her name finds someone else: the fold stays open, with why. */
export const JoinNameTaken: Story = {
  render: () => (
    <GuestJoin session="s" token="k" owner="Bruno" refusal="existe" />
  ),
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(GUEST_JOIN.refusals.existe),
    ).toBeVisible()
  },
}

/** Her name is a Presente's of this Session (#1099): tap it above. */
export const JoinNameOnList: Story = {
  render: () => (
    <GuestJoin
      session="s"
      token="k"
      owner="Bruno"
      refusal="presente"
      present="Teo"
    />
  ),
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(GUEST_JOIN.present('Teo')),
    ).toBeVisible()
  },
}

/** The Session Dono's Conta is at its quota of Pessoas (#527). */
export const JoinOverQuota: Story = {
  render: () => (
    <GuestJoin session="s" token="k" owner="Bruno" refusal="limite" />
  ),
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(GUEST_JOIN.refusals.limite),
    ).toBeVisible()
  },
}

export const TasteInvite: Story = {
  render: () => <GuestTasteInvite href="/participar/importar" />,
}

/** A guest's film list, with the invite after it. */
export const GuestFilms: Story = {
  render: () => (
    <div className="flex flex-col gap-xl">
      <LinkFilms
        view={VIEW}
        vote={{ deck: '/participar/votar', revote: '/participar/votar' }}
        questions="/participar/perguntas"
      />
      <GuestTasteInvite href="/participar/importar" />
    </div>
  ),
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('link', { name: GUEST_IMPORT.invite }),
    ).toBeVisible()
  },
}

export const Import: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('heading', { level: 1, name: GUEST_IMPORT.title }),
    ).toBeVisible()
    await expect(
      canvas.getByRole('button', { name: GUEST_IMPORT.trakt.send }),
    ).toBeVisible()
  },
}

export const Imported: Story = {
  args: { done: { notice: 'novo', ratings: 42, seen: 3 } },
}

export const ImportRefused: Story = {
  args: { refusal: 'trakt-privado' },
}

export const NotAGuest: Story = {
  args: { guest: false },
}
