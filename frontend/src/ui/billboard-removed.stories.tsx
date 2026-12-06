// What a tag Restrição took out of the top (#538): a folded strip per
// Restrição, and "Trazer de volta" per film inside it; nothing when the
// version took nothing out.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, within } from 'storybook/test'
import { RemovedStrip } from './billboard-removed'
import { MODEL } from './billboard.fixture'

const REMOVED = [
  {
    constraint: 'no_sad',
    text: '2 tirados por nada triste',
    films: [
      { id: 'tt9000601', title: 'Pequenos Milagres', tag: 'sad' },
      { id: 'tt9000701', title: 'Deserto Branco', tag: 'tearjerker' },
    ],
  },
  {
    constraint: 'no_slow',
    text: '1 tirado por nada lento',
    films: [{ id: 'tt9000702', title: 'As Horas Lentas', tag: 'slow' }],
  },
]

function Strip(props: { billboard: typeof MODEL }) {
  const [bringBack, setBringBack] = useState<string[]>([])
  return (
    <RemovedStrip
      billboard={props.billboard}
      bringBack={bringBack}
      onChange={setBringBack}
    />
  )
}

const meta = {
  component: Strip,
  args: { billboard: { ...MODEL, removed: REMOVED } },
} satisfies Meta<typeof Strip>

export default meta

type Story = StoryObj<typeof meta>

export const Folded: Story = {
  play: async ({ canvasElement }) => {
    await expect(canvasElement).toHaveTextContent(
      '2 tirados por nada triste: Pequenos Milagres (sad), Deserto Branco (tearjerker)',
    )
  },
}

export const BroughtBack: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByText(/tirados por nada triste/))
    const button = canvas.getByRole('button', {
      name: 'Trazer de volta Pequenos Milagres',
    })
    await userEvent.click(button)
    await expect(button).toHaveAttribute('aria-pressed', 'true')
    await expect(button).toHaveTextContent('Volta ✓')
  },
}

export const NothingRemoved: Story = {
  args: { billboard: MODEL },
  play: async ({ canvasElement }) => {
    await expect(canvasElement).toBeEmptyDOMElement()
  },
}
