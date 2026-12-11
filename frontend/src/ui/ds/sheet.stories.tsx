import { useState } from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import {
  expect,
  fireEvent,
  fn,
  userEvent,
  waitFor,
  within,
} from 'storybook/test'
import { Button } from './button'
import { Sheet } from './sheet'
import { scrollSheetTo } from './sheet-scroll'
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

const sheetNamed = (name: string) =>
  within(document.body).getByRole('dialog', { name }) as HTMLDialogElement

/** Never taller than 85% of the screen (#1342). */
export const AtMost85: Story = {
  args: {
    title: 'Filme',
    size: 'tall',
    children: <p className="h-[300dvh]">Muito texto.</p>,
  },
  play: async () => {
    const dialog = sheetNamed('Filme')
    if (window.innerWidth < 900)
      await expect(dialog.getBoundingClientRect().height).toBeLessThanOrEqual(
        window.innerHeight * 0.85 + 1,
      )
  },
}

/** A long title takes two lines, never cut with "…", and a section
 * scrolled to moves the body alone: the X and the title stay on top
 * (#1590). */
export const LongTitleScrolled: Story = {
  args: {
    title:
      'Quem já viu O Discreto Charme da Burguesia e Outras Histórias de Domingo?',
    size: 'tall',
    children: (
      <>
        <p className="h-[150dvh]">Muito texto.</p>
        <section id="historia-alvo">Fatos de cada um</section>
        <p className="h-[100dvh]">Mais texto.</p>
      </>
    ),
  },
  play: async () => {
    const dialog = document.querySelector<HTMLDialogElement>('dialog[open]')!
    const heading = within(dialog).getByRole('heading', { level: 2 })
    const lineHeight = Number.parseFloat(getComputedStyle(heading).lineHeight)
    await expect(heading.getBoundingClientRect().height).toBeGreaterThan(
      lineHeight * 1.5,
    )
    scrollSheetTo(document.getElementById('historia-alvo'))
    await expect(dialog.scrollTop).toBe(0)
    const close = within(dialog).getByRole('button', { name: 'Fechar' })
    await expect(close.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      dialog.getBoundingClientRect().top,
    )
    await expect(close).toBeVisible()
  },
}

/** A finger drags its top down past a quarter of it: it closes; a short
 * drag puts it back (#1342). */
export const DragToClose: Story = {
  play: async ({ args }) => {
    const dialog = sheetNamed('Ordenar por')
    const top = dialog.querySelector('header')?.parentElement
    if (!top) throw new Error('top missing')
    const touch = { pointerId: 3, pointerType: 'touch', isPrimary: true }
    const from = top.getBoundingClientRect().top + 4
    const drag = async (by: number) => {
      await fireEvent.pointerDown(top, { ...touch, clientY: from })
      await fireEvent.pointerMove(top, { ...touch, clientY: from + by })
      await fireEvent.pointerUp(top, { ...touch, clientY: from + by })
    }
    await drag(4)
    await expect(args.onClose).not.toHaveBeenCalled()
    await expect(dialog.style.translate).toBe('')
    await drag(window.innerHeight)
    await expect(args.onClose).toHaveBeenCalledOnce()
  },
}

/** A tap in the dimmed room closes it; a tap inside does not (#1342). */
export const BackdropTap: Story = {
  play: async ({ args }) => {
    const dialog = sheetNamed('Ordenar por')
    await userEvent.click(within(dialog).getByText('O conteúdo da folha.'))
    await expect(args.onClose).not.toHaveBeenCalled()
    await fireEvent.click(dialog)
    await expect(args.onClose).toHaveBeenCalledOnce()
  },
}

/** Scrolled to its end, the X is still on the screen, and closes it
 * (#1342). */
export const CloseAfterScroll: Story = {
  args: {
    title: 'Filme',
    size: 'tall',
    children: (
      <>
        <p className="h-[200dvh]">Muito texto.</p>
        <p>Fim.</p>
      </>
    ),
  },
  play: async ({ args }) => {
    const dialog = sheetNamed('Filme')
    within(dialog).getByText('Fim.').scrollIntoView()
    const close = within(dialog).getByRole('button', { name: 'Fechar' })
    await waitFor(() =>
      expect(close.getBoundingClientRect().top).toBeGreaterThanOrEqual(0),
    )
    await expect(close).toBeVisible()
    await userEvent.click(close)
    await expect(args.onClose).toHaveBeenCalledOnce()
  },
}
