// "Mostrar QR" (#396): the Link da Sessão full screen, for the phones in
// the TV room.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, fn, userEvent, within } from 'storybook/test'
import { SessionQr } from './session-qr'
import { QrDialog } from './session-qr-dialog'

/** The Cartaz keeps `open`; here, a state of the story's own. */
function Owned({
  url,
  code,
  joined,
  open,
}: {
  url: string
  code?: string | null
  joined?: boolean
  open: boolean
}) {
  const [shown, setShown] = useState(open)
  return (
    <SessionQr
      url={url}
      code={code ?? null}
      joined={joined}
      open={shown}
      onOpen={() => setShown(true)}
      onClose={() => setShown(false)}
    />
  )
}

const meta = {
  title: 'Sessões/Mostrar QR',
  component: SessionQr,
  args: {
    url: 'https://cinema.temestudo.cloud/participar?sessao=2026-11-20-iara&chave=Xq3v9b0WmT1yRk7cJp2LsZ8nHd4eGa6uVf5oBi_Nw-Y',
    open: false,
    onOpen: fn(),
    onClose: fn(),
  },
  render: ({ url, code, joined, open }) => (
    <Owned url={url} code={code} joined={joined} open={open} />
  ),
} satisfies Meta<typeof SessionQr>

export default meta

type Story = StoryObj<typeof meta>

export const Closed: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByRole('button', { name: 'Mostrar QR' }))
    const dialog = await canvas.findByRole('dialog', {
      name: 'Entrem pelo celular',
    })
    await expect(dialog).toBeVisible()
    const code = within(dialog).getByRole('img', {
      name: 'QR code do link para os Presentes',
    })
    // Big enough for a phone across the room, and square.
    const box = code.getBoundingClientRect()
    await expect(box.width).toBeGreaterThanOrEqual(160)
    await expect(box.height).toBe(box.width)
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Fechar' }),
    )
    await expect(canvas.queryByRole('dialog')).toBeNull()
  },
}

export const Open: Story = {
  args: { open: true },
  play: async ({ canvasElement }) => {
    const dialog = await within(canvasElement).findByRole('dialog', {
      name: 'Entrem pelo celular',
    })
    await expect(dialog).toBeVisible()
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Fechar' }),
    )
    await expect(within(canvasElement).queryByRole('dialog')).toBeNull()
  },
}

/** With the join code under the QR (#646), for a TV browser or a phone
 * without a camera. */
export const WithCode: Story = {
  args: { open: true, code: 'K7P3XM' },
  play: async ({ canvasElement }) => {
    const dialog = await within(canvasElement).findByRole('dialog', {
      name: 'Entrem pelo celular',
    })
    await expect(
      within(dialog).getByText(
        'Sem câmera? Abra cinema.temestudo.cloud/participar e digite o código:',
      ),
    ).toBeVisible()
    await expect(
      within(dialog).getByLabelText('Código da Sessão: K 7 P 3 X M'),
    ).toHaveTextContent('K7P3XM')
    // The QR still fits beside the code.
    const qr = within(dialog).getByRole('img', {
      name: 'QR code do link para os Presentes',
    })
    await expect(qr.getBoundingClientRect().width).toBeGreaterThanOrEqual(160)
  },
}

/** The dialog alone, as "Mostrar QR" loads it (#898). */
export const Dialog: Story = {
  render: ({ url }) => (
    <QrDialog url={url} code="K7P3XM" onClose={() => undefined} />
  ),
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('dialog', {
        name: 'Entrem pelo celular',
      }),
    ).toBeVisible()
  },
}

/** Someone besides the Dono is in already (#1407): the way in is one
 * quiet row, "Chamar · K7P3XM", that opens the same dialog. */
export const Joined: Story = {
  args: { joined: true, code: 'K7P3XM' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('button', {
        name: 'Chamar, Código da Sessão: K 7 P 3 X M',
      }),
    ).toHaveTextContent('Chamar · K7P3XM')
    await expect(
      canvas.queryByRole('button', { name: 'Mostrar QR' }),
    ).toBeNull()
  },
}
