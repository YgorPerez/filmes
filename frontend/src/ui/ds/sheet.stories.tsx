import { useState } from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, waitFor, within } from 'storybook/test'
import { Button } from './button'
import { Sheet } from './sheet'
import { dark, light } from './theme-decorators'

const meta = {
  title: 'Design system/Sheet',
  parameters: { axe: true, tapTargets: true },
  component: Sheet,
  args: {
    open: true,
    onClose: fn(),
    title: 'Ordenar por',
    children: 'O conteúdo da folha.',
  },
  decorators: [light],
} satisfies Meta<typeof Sheet>

export default meta

type Story = StoryObj<typeof meta>

/** As tall as its content, from the bottom. */
export const Auto: Story = {
  play: async ({ args }) => {
    const dialog = within(document.body).getByRole('dialog', {
      name: 'Ordenar por',
    })
    await expect(dialog).toBeVisible()
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Fechar' }),
    )
    await expect(args.onClose).toHaveBeenCalled()
  },
}

/** Over the whole screen, with an action and a footer. */
export const Full: Story = {
  args: {
    size: 'full',
    title: 'Filtros',
    action: <Button variant="quiet">Limpar tudo</Button>,
    footer: <Button size="lg">Ver 1.284 filmes</Button>,
  },
}

function Opening() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        Abrir
      </Button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Quem está">
        <p>Você e Iara.</p>
      </Sheet>
    </>
  )
}

/** Opens on a tap and closes from its header. (Esc is the browser's own,
 * which a script's key press does not reach: `pieces.test.tsx` sends the
 * dialog's `cancel`.) */
export const OpenAndClose: Story = {
  decorators: [dark],
  render: () => <Opening />,
  play: async ({ canvasElement }) => {
    await userEvent.click(
      within(canvasElement).getByRole('button', { name: 'Abrir' }),
    )
    const dialog = within(document.body).getByRole('dialog', {
      name: 'Quem está',
    })
    await expect(dialog).toBeVisible()
    // The sheet and the dimmed room behind it take the same 200ms, to
    // open and to close (#1178).
    for (const part of [undefined, '::backdrop'])
      await expect(getComputedStyle(dialog, part).transitionDuration).toMatch(
        /^0\.2s(?:, 0\.2s)*$/u,
      )
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Fechar' }),
    )
    await waitFor(() => expect((dialog as HTMLDialogElement).open).toBe(false))
  },
}

/** With a description: what the sheet is for, read with its name. */
export const Described: Story = {
  args: {
    title: 'Bloquear Beto?',
    description: 'Vocês deixam de ver o Perfil um do outro.',
  },
  play: async () => {
    const dialog = within(document.body).getByRole('dialog', {
      name: 'Bloquear Beto?',
    })
    await expect(dialog).toHaveAccessibleDescription(
      'Vocês deixam de ver o Perfil um do outro.',
    )
  },
}
