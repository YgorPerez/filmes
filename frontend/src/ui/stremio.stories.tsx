// The Stremio add-on (#698): her ficha before connecting, connected with
// questions, right after connecting (the link from the fragment), on
// another Dono's page; and the home's questions.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { StremioReminder, StremioSection } from './stremio'
import {
  STREMIO_CONNECTED,
  STREMIO_NEW,
  STREMIO_QUESTIONS,
} from './stremio.fixture'

const meta = {
  component: StremioSection,
  args: { slug: 'bruno', panel: STREMIO_NEW },
} satisfies Meta<typeof StremioSection>

export default meta

type Story = StoryObj<typeof meta>

/** Without a link: "Conectar ao Stremio" and the Trakt help. */
export const NotConnected: Story = {
  args: { slug: 'teo' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const button = canvas.getByRole('button', { name: 'Conectar ao Stremio' })
    await expect(button.closest('form')).toHaveAttribute(
      'action',
      '/pessoas/teo/stremio',
    )
    await expect(canvas.getByText(/ligue o Trakt no Stremio/)).toBeVisible()
    await expect(
      canvas.queryByRole('button', { name: 'Desconectar' }),
    ).toBeNull()
  },
}

export const Connected: Story = { args: { panel: STREMIO_CONNECTED } }

/** Right after "Conectar ao Stremio": the page's fragment holds the token. */
export const NewLink: Story = {
  args: { panel: STREMIO_CONNECTED, answer: 'conectado' },
  beforeEach: () => {
    const before = window.location.href
    window.history.replaceState(
      window.history.state,
      '',
      `${window.location.pathname}${window.location.search}#stremio-link=AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcd`,
    )
    return () => window.history.replaceState(window.history.state, '', before)
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const path =
      '/stremio/AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcd/manifest.json'
    await expect(
      await canvas.findByRole('link', { name: 'Instalar no Stremio' }),
    ).toHaveAttribute('href', `stremio://${window.location.host}${path}`)
    await expect(canvas.getByLabelText('Endereço do add-on')).toHaveValue(
      `${window.location.origin}${path}`,
    )
    // Shown once: the token leaves the address.
    await expect(window.location.hash).toBe('#stremio')
    await expect(
      canvas.getByRole('button', { name: 'Gerar um link novo' }),
    ).toBeVisible()
    await expect(
      canvas.getByRole('button', { name: 'Desconectar' }),
    ).toBeVisible()
  },
}

/** On another Pessoa's page (#1101): the ficha talks about her. */
export const OtherPessoa: Story = {
  args: { slug: 'teo', name: 'Teo', panel: STREMIO_CONNECTED },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText(/^Um add-on de Teo\./)).toBeVisible()
    await expect(canvas.queryByText(/só seu/)).toBeNull()
    await expect(canvas.getByText(/o que Teo terminou/)).toBeVisible()
    await expect(canvas.queryByText(/Você viu/)).toBeNull()
  },
}

/** A child's page, not connected (#1299): the ficha folded, one tap
 * opens it. */
export const ChildFolded: Story = {
  args: { slug: 'luna', name: 'Luna', folded: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const region = canvas.getByRole('region', { name: 'Stremio' })
    await expect(region.querySelector('details')).not.toHaveAttribute('open')
    // The summary says it; the folded body says it again, hidden.
    await expect(canvas.getAllByText('Ainda não conectado.')[0]).toBeVisible()
  },
}

/** Another Dono's page: no buttons, no questions. */
export const OtherOwner: Story = {
  args: { slug: 'vera', panel: { ...STREMIO_CONNECTED, editable: false } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.queryAllByRole('button')).toEqual([])
    await expect(canvas.getByText(/conecta o próprio Stremio/)).toBeVisible()
  },
}

export const HomeQuestions: StoryObj<typeof StremioReminder> = {
  render: () => <StremioReminder slug="bruno" questions={STREMIO_QUESTIONS} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByText('Você viu Pequenos Milagres (2019) ontem?'),
    ).toBeVisible()
    await expect(
      canvas.getByText('Você viu As Horas Lentas (2021) em 18 nov?'),
    ).toBeVisible()
    const form = canvas.getByRole('form', {
      name: 'Se viu Pequenos Milagres (2019)',
    })
    await expect(form).toHaveAttribute('action', '/pessoas/bruno/stremio')
    await expect(
      within(form).getByRole('button', { name: 'Não vi' }),
    ).toBeVisible()
    await expect(form.querySelector('input[name="voltar"]')).toHaveAttribute(
      'value',
      'inicio',
    )
  },
}

const NO_QUESTIONS = { today: '2026-11-21', list: [] }

/** The home with no question: nothing. */
export const HomeNoQuestion: StoryObj<typeof StremioReminder> = {
  render: () => <StremioReminder slug="bruno" questions={NO_QUESTIONS} />,
  play: async ({ canvasElement }) => {
    await expect(canvasElement.textContent).toBe('')
  },
}

/** The home right after an answer: the notice alone. */
export const HomeAnswered: StoryObj<typeof StremioReminder> = {
  render: () => (
    <StremioReminder
      slug="bruno"
      questions={NO_QUESTIONS}
      answer="respondido"
    />
  ),
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('status')).toHaveTextContent(
      /Nota salva/,
    )
  },
}
