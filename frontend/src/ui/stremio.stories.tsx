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

export const NotConnected: Story = {
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('button', {
        name: 'Conectar ao Stremio',
      }),
    ).toBeVisible()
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
    await expect(
      await within(canvasElement).findByRole('link', {
        name: 'Instalar no Stremio',
      }),
    ).toHaveAttribute('href', expect.stringMatching(/^stremio:\/\//))
  },
}

/** On another Pessoa's page (#1101): the ficha talks about her. */
export const OtherPessoa: Story = {
  args: { slug: 'teo', name: 'Teo', panel: STREMIO_CONNECTED },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(/^Um add-on de Teo\./),
    ).toBeVisible()
  },
}

export const OtherOwner: Story = {
  args: { panel: { ...STREMIO_CONNECTED, editable: false } },
}

export const HomeQuestions: StoryObj<typeof StremioReminder> = {
  render: () => <StremioReminder slug="bruno" questions={STREMIO_QUESTIONS} />,
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(
        'Você viu Pequenos Milagres (2019) ontem?',
      ),
    ).toBeVisible()
  },
}
