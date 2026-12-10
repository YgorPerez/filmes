// The reply: the acrescentar box with the Clima chips and the bar with
// Enviar and the status line.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, within } from 'storybook/test'
import { MODEL } from './billboard.fixture'
import type { Marks } from './billboard-marks'
import { ReplyBar, ReplyBox, SkipToSend } from './billboard-reply'

const NO_MARKS: Marks = { addition: '', moods: null, panel: null, films: {} }

/** The box with its marks held here, as the Cartaz holds them. */
function Box({ kept }: { kept: boolean | null }) {
  const [marks, setMarks] = useState(NO_MARKS)
  return (
    <form>
      <ReplyBox
        billboard={MODEL}
        marks={marks}
        kept={kept}
        onAddition={(addition) => setMarks({ ...marks, addition })}
        onMoods={(moods) => setMarks({ ...marks, moods })}
      />
    </form>
  )
}

const meta = {
  component: ReplyBar,
  args: {
    summary: '1 trocado e 1 já visto',
    message: '',
  },
} satisfies Meta<typeof ReplyBar>

export default meta

type Story = StoryObj<typeof meta>

export const AdditionBox: Story = {
  render: () => <Box kept />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const field = canvas.getByRole('textbox')
    await userEvent.type(field, 'chegou a Ana')
    await expect(field).toHaveValue('chegou a Ana')
    // "Responder" reads at a heading's step, and the Clima fold opens.
    await expect(
      canvas.getByRole('heading', { level: 2, name: 'Responder' }),
    ).toBeVisible()
    await userEvent.click(canvas.getByText('Mudar o Clima (refaz a lista)'))
    await expect(canvas.getByRole('group', { name: /^Clima/u })).toBeVisible()
  },
}

export const AdditionBoxNotKept: Story = { render: () => <Box kept={false} /> }

/** Before the page hydrates the line holds its place, unseen (#984). */
export const AdditionBoxHydrating: Story = {
  render: () => <Box kept={null} />,
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(/ficam salvas neste navegador/u),
    ).not.toBeVisible()
  },
}

export const Bar: Story = {}

/** Nothing marked yet: Enviar is off (#934), in the sunken tone with
 * the explaining text, not a faded orange (#1091); the line says what to
 * mark. */
export const BarNothingMarked: Story = {
  args: { summary: '', ready: false },
  play: async ({ canvasElement }) => {
    const send = within(canvasElement).getByRole('button', { name: 'Enviar' })
    await expect(send).toBeDisabled()
    await expect(getComputedStyle(send).opacity).toBe('1')
  },
}

/** A long summary wraps whole, never cut (#1091). */
export const BarLongSummary: Story = {
  args: {
    summary:
      '2 trocados, 1 já visto, 1 filme com estrelas, 1 comentário e 1 acréscimo ao pedido',
  },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(/e 1 acréscimo ao pedido$/u),
    ).toBeVisible()
  },
}

/** "Ir para Enviar" in a card (#1091): out of the tab order until
 * something is marked, then seen while focused, and it takes the focus
 * to Enviar. */
export const SkipLink: Story = {
  render: (args) => (
    <form onSubmit={(event) => event.preventDefault()}>
      <button type="button">Trocar</button>
      <SkipToSend />
      <ReplyBar {...args} />
    </form>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByRole('button', { name: 'Trocar' }))
    await userEvent.tab()
    const skip = canvas.getByRole('link', { name: 'Ir para Enviar' })
    await expect(skip).toHaveFocus()
    await expect(skip).toBeVisible()
    await userEvent.keyboard('{Enter}')
    await expect(canvas.getByRole('button', { name: 'Enviar' })).toHaveFocus()
  },
}

/** Nothing marked: the skip link is not there to tab to. */
export const SkipLinkNothingMarked: Story = {
  args: { summary: '', ready: false },
  render: SkipLink.render,
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).queryByRole('link', { name: 'Ir para Enviar' }),
    ).toBeNull()
  },
}

export const BarWithStatus: Story = { args: { message: 'Nada marcado ainda.' } }

export const BarSending: Story = {
  args: { sending: true },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('button', { name: 'Enviando…' }),
    ).toBeVisible()
  },
}

/** Another Clima, in bold, since it redoes the whole list. */
export const BarWithClima: Story = {
  args: { summary: '1 trocado', moods: ['leve', 'pra rir'] },
}

/** An acrescentar the reading did not take: send it as it is, or fix it
 * (#272). */
export const BarUnread: Story = {
  args: { unread: { words: ['xpto'], onEdit: () => {} } },
}

/** A list filter in the acrescentar (#1221): it does not apply it, so the
 * bar says so and Editar o pedido comes filled with it. */
export const BarListFilter: Story = {
  args: {
    unread: {
      words: [],
      filters: ['nada de animação'],
      editRequest: '/sessoes/s/pedido?filtro=nada+de+anima%C3%A7%C3%A3o',
      onEdit: () => {},
    },
  },
  play: async ({ canvasElement }) => {
    const bar = within(canvasElement)
    await expect(bar.getByRole('alert')).toHaveTextContent(
      '“nada de animação” é um filtro: mude em Editar o pedido.',
    )
    await expect(bar.queryByText(/Não entendi/u)).toBeNull()
    await expect(
      bar.getByRole('link', { name: 'Editar o pedido' }),
    ).toHaveAttribute(
      'href',
      '/sessoes/s/pedido?filtro=nada+de+anima%C3%A7%C3%A3o',
    )
  },
}

/** An exclusion understood, and nothing else left unread (#1411): one
 * tap applies it, and Enviar assim is gone. */
export const BarExclusion: Story = {
  args: {
    unread: {
      words: [],
      filters: ['nada de animação'],
      excluded: ['animação'],
      onEdit: () => {},
    },
  },
  play: async ({ canvasElement }) => {
    const bar = within(canvasElement)
    await expect(bar.getByRole('alert')).toHaveTextContent(
      'Entendi “nada de animação”.',
    )
    await expect(
      bar.getByRole('button', { name: 'Tirar animação e refazer' }),
    ).toHaveAttribute('value', 'filtros')
    await expect(bar.queryByRole('button', { name: 'Enviar assim' })).toBeNull()
  },
}

/** The bar under an acrescentar it read, held here as the Cartaz holds
 * them: the question is about the text it read. */
function ReadThenTyped() {
  const read = 'nada de animação'
  const [marks, setMarks] = useState({ ...NO_MARKS, addition: read })
  return (
    <form>
      <ReplyBox
        billboard={MODEL}
        marks={marks}
        kept
        onAddition={(addition) => setMarks({ ...marks, addition })}
        onMoods={(moods) => setMarks({ ...marks, moods })}
      />
      <ReplyBar
        summary=""
        message=""
        addition={marks.addition}
        unread={{
          words: [],
          filters: [read],
          excluded: ['animação'],
          read,
          onEdit: () => {},
        }}
      />
    </form>
  )
}

/** An exclusion read, then new words typed (#1449): the question was
 * about the old text, so Enviar is back and nothing sends the exclusion. */
export const BarExclusionRetyped: Story = {
  render: () => <ReadThenTyped />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('button', { name: 'Tirar animação e refazer' }),
    ).toBeVisible()
    await userEvent.type(
      canvas.getByRole('textbox', { name: /Acrescentar/u }),
      ' e algo leve',
    )
    await expect(
      canvas.queryByRole('button', { name: 'Tirar animação e refazer' }),
    ).toBeNull()
    await expect(canvas.getByRole('button', { name: 'Enviar' })).toBeEnabled()
  },
}
