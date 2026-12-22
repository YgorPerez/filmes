import type { Meta, StoryObj } from '@storybook/react-vite'
import {
  expect,
  fireEvent,
  fn,
  userEvent,
  waitFor,
  within,
} from 'storybook/test'
import { useState } from 'react'
import { Button } from './button'
import { Modal } from './modal'
import ModalDialog from './modal-dialog'
import { light } from './theme-decorators'

export default { title: 'Design system/Modal' } satisfies Meta

const modalMeta = {
  title: 'Design system/Modal',
  parameters: { axe: true, tapTargets: true },
  component: Modal,
  args: {
    open: true,
    onClose: fn(),
    look: 'confirm',
    labelledBy: 'pergunta',
    children: (
      <>
        <h2 id="pergunta" className="text-title-m font-bold">
          Excluir esta Sessão?
        </h2>
        <p>Os votos e a escolha somem, e não há como voltar atrás.</p>
        <div className="flex flex-wrap gap-2">
          <Button variant="danger">Excluir</Button>
          <Button variant="secondary">Manter</Button>
        </div>
      </>
    ),
  },
  decorators: [light],
} satisfies Meta<typeof Modal>

type ModalStory = StoryObj<typeof modalMeta>

const opened = async () =>
  within(document.body).findByRole('dialog', { name: 'Excluir esta Sessão?' })

/** Before something that has no way back. */
export const ModalConfirm: ModalStory = {
  render: (args) => <Modal {...args} />,
  parameters: modalMeta.parameters,
  decorators: modalMeta.decorators,
  args: modalMeta.args,
  play: async () => {
    await expect(await opened()).toBeVisible()
  },
}

/** The small one over the votes: dark in both themes. */
export const ModalQuestion: ModalStory = {
  ...ModalConfirm,
  args: { ...modalMeta.args, look: 'question' },
}

/** A column to read over the page. */
export const ModalReading: ModalStory = {
  ...ModalConfirm,
  args: { ...modalMeta.args, look: 'reading' },
}

/** The whole screen, as the QR code takes it. */
export const ModalCover: ModalStory = {
  ...ModalConfirm,
  args: {
    ...modalMeta.args,
    look: 'cover',
    children: (
      <div className="flex flex-col gap-lg">{modalMeta.args.children}</div>
    ),
  },
}

/** The open modal's own module, the one `Modal` loads. */
export const ModalDialogModule: ModalStory = {
  ...ModalConfirm,
  render: (args) => <ModalDialog {...args} />,
}

function Asking() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button variant="danger" onClick={() => setOpen(true)}>
        Excluir Sessão
      </Button>
      <Modal {...modalMeta.args} open={open} onClose={() => setOpen(false)} />
    </>
  )
}

/** The focus goes in, Esc closes it, and the focus goes back to the button. */
export const ModalKeyboard: ModalStory = {
  render: () => <Asking />,
  parameters: modalMeta.parameters,
  decorators: modalMeta.decorators,
  args: modalMeta.args,
  play: async ({ canvasElement }) => {
    const button = within(canvasElement).getByRole('button', {
      name: 'Excluir Sessão',
    })
    await userEvent.click(button)
    const dialog = await opened()
    await waitFor(() => expect(dialog).toContainElement(focused()))
    // What Esc and the phone's Back give a native dialog; a key pressed by
    // script does not reach it.
    await fireEvent(dialog, new Event('cancel', { cancelable: true }))
    await waitFor(() => expect(dialog).not.toBeVisible())
    await waitFor(() => expect(button).toHaveFocus())
  },
}

/** A press at a point of the dialog, down there and up at `up`. */
async function press(
  dialog: HTMLElement,
  down: readonly [number, number],
  up = down,
) {
  await fireEvent.pointerDown(dialog, { clientX: down[0], clientY: down[1] })
  await fireEvent.click(dialog, { clientX: up[0], clientY: up[1] })
}

/** A press outside cancels; one on its padding, or a drag that ends outside,
 * does not. */
export const ModalPressOutside: ModalStory = {
  ...ModalKeyboard,
  play: async ({ canvasElement }) => {
    const button = within(canvasElement).getByRole('button', {
      name: 'Excluir Sessão',
    })
    await userEvent.click(button)
    const dialog = await opened()
    await waitFor(() => expect(dialog).toBeVisible())
    const { left, top } = dialog.getBoundingClientRect()
    const padding = [left + 5, top + 5] as const
    const outside = [left - 5, top - 5] as const
    await press(dialog, padding)
    await press(dialog, padding, outside)
    await expect(dialog).toBeVisible()
    await press(dialog, outside)
    await waitFor(() => expect(dialog).not.toBeVisible())
    await waitFor(() => expect(button).toHaveFocus())
  },
}

const focused = () =>
  document.activeElement instanceof HTMLElement ? document.activeElement : null
