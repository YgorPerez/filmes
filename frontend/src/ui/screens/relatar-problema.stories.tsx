import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, screen, userEvent, waitFor, within } from 'storybook/test'
import { describePlaying } from '@filmes/finder/failure-report'
import { ReportSheet } from '../report-problem'
import { onScreen } from './screen.fixture'

// The sheet of "Relatar problema" (#2928): over a page, over a film that plays, on a Perfil infantil, and once sent.
// `/api/falhas` is a stand-in here.

const PLAYING = {
  operation: 'playback' as const,
  code: 'reported' as const,
  film: 'tt9000301',
  file: {
    name: 'Cidade.de.Vidro.2012.1080p.WEB-DL.mkv',
    size: 2_147_483_648,
    resolution: 1080,
    provider: 'torrentio',
    route: 'debrid' as const,
  },
  position: 754,
  audio: 'pt-BR',
  subtitle: 'pt-BR',
  steps: [{ step: 'start', ago: 4210, duration: 1830, status: 200 }],
}

/** The server's answers: whether it takes her words, and that it kept the
 * report. */
const server = (words: boolean) => () => {
  const real = window.fetch
  window.fetch = async (address, init) =>
    typeof address === 'string' && address.startsWith('/api/falhas')
      ? init?.method === 'POST'
        ? new Response(null, { status: 204 })
        : Response.json({ automatic: false, words })
      : real(address, init)
  const stop = describePlaying(() => [PLAYING, ['bruno']])
  return () => {
    stop()
    window.fetch = real
  }
}

export default {
  title: 'Screens/Relatar problema',
  component: ReportSheet,
  ...onScreen('/filme/tt9000301'),
  args: { watchers: [], onClose: fn() },
  beforeEach: server(true),
} satisfies Meta<typeof ReportSheet>

type Story = StoryObj<typeof ReportSheet>

const sheet = async () =>
  within(await screen.findByRole('dialog', { name: 'Relatar problema' }))

export const Web: Story = {
  play: async () => {
    const report = await sheet()
    await expect(
      await report.findByRole('textbox', { name: 'O que aconteceu?' }),
    ).toBeVisible()
    await expect(report.getByText('00:12:34')).toBeInTheDocument()
  },
}

export const PerfilInfantil: Story = {
  beforeEach: server(false),
  play: async () => {
    const report = await sheet()
    await expect(await report.findByText(/^Vai sem nome/)).toBeInTheDocument()
    await expect(report.queryByRole('textbox')).toBeNull()
    await expect(report.queryByText('Juntar uma imagem')).toBeNull()
    await expect(report.getByRole('button', { name: 'Enviar' })).toBeEnabled()
  },
}

export const Enviado: Story = {
  play: async () => {
    const report = await sheet()
    const send = await report.findByRole('button', { name: 'Enviar' })
    await waitFor(() => expect(send).toBeEnabled())
    await userEvent.click(send)
    await expect(
      await report.findByText('Problema enviado. Obrigado!'),
    ).toBeVisible()
  },
}
