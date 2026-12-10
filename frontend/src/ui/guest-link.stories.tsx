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
    // Folded until tapped; the form posts her name with the link.
    const form = canvasElement.querySelector<HTMLFormElement>(
      'form[action="/participar/entrar"]',
    )!
    await expect(form.closest('details')).not.toHaveAttribute('open')
    const data = new FormData(form)
    await expect([data.get('sessao'), data.get('chave')]).toEqual(['s', 'k'])
    await userEvent.click(canvas.getByText(GUEST_JOIN.open))
    await expect(
      canvas.getByText(/Bruno pode tirar você da lista/u),
    ).toBeVisible()
    await expect(canvas.getByLabelText(/Seu nome/u)).toBeVisible()
    await expect(
      canvas.getByRole('button', { name: GUEST_JOIN.join }),
    ).toBeVisible()
    // No browser bubble (#1236): an empty name is told under the field,
    // in Portuguese, without the post.
    await expect(form).toHaveAttribute('novalidate')
    await userEvent.click(canvas.getByRole('button', { name: GUEST_JOIN.join }))
    await expect(canvas.getByText(GUEST_JOIN.refusals.nome)).toBeVisible()
    await expect(canvas.getByLabelText(/Seu nome/u)).toHaveAttribute(
      'aria-invalid',
      'true',
    )
    await expect(canvas.getByLabelText(/Seu nome/u)).toHaveFocus()
  },
}

/** Her name finds someone else: the fold stays open, with why. */
export const JoinNameTaken: Story = {
  render: () => (
    <GuestJoin session="s" token="k" owner={null} refusal="existe" />
  ),
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(GUEST_JOIN.refusals.existe),
    ).toBeVisible()
    await expect(canvasElement.querySelector('details')).toHaveAttribute('open')
    const name = within(canvasElement).getByRole('textbox', {
      name: /Seu nome/u,
    })
    await expect(name).toHaveAttribute('aria-invalid', 'true')
    await expect(name).toHaveAccessibleDescription(GUEST_JOIN.refusals.existe)
    // The Session's Dono has no name to say here.
    await expect(
      within(canvasElement).getByText(/Quem abriu a Sessão pode tirar/u),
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
      present="teo"
    />
  ),
  play: async ({ canvasElement }) => {
    // By her name, as a name is written.
    await expect(
      within(canvasElement).getByText(
        'Teo já está na lista: toque no nome acima.',
      ),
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

/** Her Letterboxd profile first, the one velvet button; Trakt and the ZIP
 * folded under it (#1295). */
export const Import: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('heading', { level: 1, name: GUEST_IMPORT.title }),
    ).toBeVisible()
    await expect(
      canvas.getByRole('button', { name: GUEST_IMPORT.letterboxd.send }),
    ).toBeVisible()
    const fold = canvasElement.querySelector('details')!
    await expect(fold).not.toHaveAttribute('open')
    await userEvent.click(canvas.getByText(GUEST_IMPORT.otherWays))
    await expect(
      canvas.getByRole('button', { name: GUEST_IMPORT.trakt.send }),
    ).toBeVisible()
    // Her Letterboxd, her Trakt and a file, each a form to the same address.
    const forms = [...canvasElement.querySelectorAll('form')]
    await expect(forms.map((f) => new FormData(f).get('acao'))).toEqual([
      'rss',
      'trakt',
      'arquivo',
    ])
    for (const form of forms)
      await expect(form).toHaveAttribute('action', ACTION)
    await expect(forms[2]).toHaveAttribute('enctype', 'multipart/form-data')
  },
}

export const Imported: Story = {
  args: { done: { notice: 'novo', ratings: 1, seen: 2 } },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('status').textContent).toBe(
      'Pronto: entraram 1 nota e 2 filmes vistos. A lista da noite foi refeita com o seu gosto.',
    )
  },
}

/** From Como foi, after the night (#1356): no list was redone, and the
 * way back is her Nota. */
export const ImportedAfterTheNight: Story = {
  args: {
    afterNight: true,
    action: '/como-foi/s/marina/gosto/enviar?chave=k',
    back: '/como-foi/s/marina?chave=k',
    done: { notice: 'novo', ratings: 3, seen: 0 },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByRole('status').textContent).toBe(
      'Pronto: entraram 3 notas. O filmes acerta mais pra você nas próximas noites.',
    )
    await expect(
      canvas.getByRole('link', { name: GUEST_IMPORT.afterNight.back }),
    ).toHaveAttribute('href', '/como-foi/s/marina?chave=k')
  },
}

/** A refusal of Trakt opens the fold it sits in. */
export const ImportRefused: Story = {
  args: { refusal: 'trakt-privado' },
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelector('details')).toHaveAttribute('open')
    await expect(
      within(canvasElement).getByText(GUEST_IMPORT.refusals['trakt-privado']),
    ).toBeVisible()
  },
}

/** A refusal sits under its own form: her Letterboxd name, not Trakt's. */
export const ImportRefusedLetterboxd: Story = {
  args: { refusal: 'usuario' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('textbox', {
        name: new RegExp(GUEST_IMPORT.letterboxd.user, 'u'),
      }),
    ).toHaveAttribute('aria-invalid', 'true')
    await expect(
      canvas.getByRole('textbox', {
        name: new RegExp(GUEST_IMPORT.trakt.user, 'u'),
        hidden: true,
      }),
    ).not.toHaveAttribute('aria-invalid')
    // Her Letterboxd's refusal leaves Trakt and the file folded.
    await expect(canvasElement.querySelector('details')).not.toHaveAttribute(
      'open',
    )
  },
}

/** Someone the Dono invited: the page is not for her. */
export const NotAGuest: Story = {
  args: { guest: false },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText(GUEST_IMPORT.notGuest)).toBeVisible()
    await expect(canvas.queryByRole('textbox')).toBeNull()
  },
}
