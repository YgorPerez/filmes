import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, screen } from 'storybook/test'
import { QrDialog } from '../session-qr-dialog'
import { onScreen } from './screen.fixture'

// "Chamar" of a Sessão (#396, #3039): the QR, with the code behind "Não
// consigo ler o QR".

const CODE = 'K7M2QP'

export default {
  title: 'Screens/Sessao Chamar',
  component: QrDialog,
  ...onScreen('/sessoes/2026-11-20-noite'),
  args: {
    url: `https://finder.temestudo.cloud/participar?sessao=2026-11-20-noite&chave=${'a'.repeat(43)}`,
    code: CODE,
    onClose: fn(),
  },
} satisfies Meta<typeof QrDialog>

/** The code is nowhere on the page, accessible names included. */
export const Web: StoryObj<typeof QrDialog> = {
  play: async () => {
    await screen.findByRole('img', {
      name: 'QR code do link para os Presentes',
    })
    const page = document.body.innerHTML
    await expect(page).not.toContain(CODE)
    await expect(page).not.toContain(CODE.split('').join(' '))
  },
}

export const Code: StoryObj<typeof QrDialog> = {
  play: async ({ userEvent }) => {
    const link = await screen.findByRole('button', {
      name: 'Não consigo ler o QR',
    })
    await userEvent.click(link)
    await expect(await screen.findByText(CODE)).toBeVisible()
    await expect(link).toHaveAttribute('aria-expanded', 'true')
  },
}
