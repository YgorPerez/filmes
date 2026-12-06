// Nada agradou? (#549): after two versions with every film Trocado or Já
// vi, the Cartaz asks for a new request above the list.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, within } from 'storybook/test'
import { AskRequest } from './billboard-ask'
import { ASK } from './billboard-ask.copy'
import { emptyMarks } from './billboard-marks'
import { MODEL } from './billboard.fixture'

const PRESETS = ['Noite com as crianças', 'Encontro']

const meta = {
  component: AskRequest,
  args: {
    billboard: { ...MODEL, askRequest: { presets: PRESETS } },
    marks: emptyMarks(),
    onAddition: fn(),
    onMoods: fn(),
  },
} satisfies Meta<typeof AskRequest>

export default meta

type Story = StoryObj<typeof meta>

export const Asking: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByRole('heading', { name: ASK.title })).toBeVisible()
    canvas.getByRole('checkbox', { name: 'Encontro' }).click()
    await expect(args.onAddition).toHaveBeenCalledWith('Encontro')
  },
}

export const NotAsking: Story = {
  args: { billboard: MODEL },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).queryByRole('heading', { name: ASK.title }),
    ).toBeNull()
  },
}
