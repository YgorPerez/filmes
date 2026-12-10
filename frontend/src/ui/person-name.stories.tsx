// "Seu nome" (#926): Meu gosto's slip, and the bare form the Guia de
// início holds.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { GuideName, NameForm, NameSlip } from './person-name'
import { PlainNotice } from './person-parts'

const meta = {
  component: NameSlip,
  parameters: { layout: 'padded' },
  args: { slug: 'ana-souza', name: 'ana.souza' },
} satisfies Meta<typeof NameSlip>

export default meta

type Story = StoryObj<typeof meta>

/** What the name's form posts. */
const fields = (canvasElement: HTMLElement) =>
  Object.fromEntries(
    new FormData(
      within(canvasElement)
        .getByRole('button', { name: 'Salvar nome' })
        .closest('form')!,
    ),
  )

export const Prefilled: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByRole('textbox', { name: 'Nome' })).toHaveValue(
      'ana.souza',
    )
  },
}

export const Saved: Story = {
  args: { name: 'Ana Souza', status: <PlainNotice>Nome salvo.</PlainNotice> },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText('Nome salvo.')).toBeVisible()
    // Meu gosto's slip stays on the page: no `voltar`.
    await expect(fields(canvasElement).voltar).toBeUndefined()
  },
}

export const Refused: Story = {
  args: { name: '', problem: { field: 'nome', problem: 'required' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText('Falta o nome.')).toBeVisible()
  },
}

export const InTheGuide: Story = {
  render: (args) => (
    <NameForm slug={args.slug} name={args.name} back="inicio" />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('button', { name: 'Salvar nome' }),
    ).toBeVisible()
  },
}

export const GuideQuestion: Story = {
  render: (args) => (
    <GuideName slug={args.slug} name="Ana" refusal="nome-usado" />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText('Como quer ser chamado?')).toBeVisible()
    await expect(
      canvas.getByText(/Outra Pessoa já tem esse nome/),
    ).toBeVisible()
    // Prefilled, posting `renomear` and coming back home.
    await expect(fields(canvasElement)).toMatchObject({
      acao: 'renomear',
      voltar: 'inicio',
      nome: 'Ana',
    })
  },
}
