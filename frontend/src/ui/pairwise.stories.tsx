// A Presente's Pergunta par a par on the Link da Sessão, and the invite to it.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { PairwiseQuestion, PairwiseSkeleton } from './pairwise'
import { PAIRWISE } from './pairwise.copy'

const LINK = { session: '2026-11-20-teo', token: 'k'.repeat(43), person: 'teo' }
const FAROL = {
  id: 'tt9000101',
  title: 'O Farol de Areia',
  year: 2012,
  poster: null,
}
const PONTE = {
  id: 'tt9000201',
  title: 'Ponte Aérea',
  year: 2016,
  poster: null,
}

const meta = {
  component: PairwiseQuestion,
  args: {
    page: { answered: 2, total: 10, pair: [PONTE, FAROL] },
    link: LINK,
    back: '/participar?sessao=2026-11-20-teo',
    owner: 'Bruno',
  },
} satisfies Meta<typeof PairwiseQuestion>

export default meta

type Story = StoryObj<typeof meta>

const textOf = (canvasElement: HTMLElement, role: 'alert' | 'status') =>
  within(canvasElement).getByRole(role).textContent

const notKept = async (canvasElement: HTMLElement) => {
  await expect(textOf(canvasElement, 'alert')).toBe(PAIRWISE.failed)
}

/** Every pair answered: the thanks, and no form left. */
const thanks = async (canvasElement: HTMLElement) => {
  await expect(textOf(canvasElement, 'status')).toBe(PAIRWISE.done('Bruno'))
  await expect(within(canvasElement).queryByRole('form')).toBeNull()
}

const noneAsked = async (canvasElement: HTMLElement) => {
  await expect(textOf(canvasElement, 'status')).toBe(PAIRWISE.none)
}

const engineOff = async (canvasElement: HTMLElement) => {
  await expect(textOf(canvasElement, 'alert')).toBe(PAIRWISE.unavailable)
}

export const Question: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText('Pergunta 3 de 10')).toBeVisible()
    await expect(
      canvas.getByRole('button', { name: 'Ponte Aérea (2016)' }),
    ).toBeVisible()
  },
}

export const Failed: Story = {
  args: { failed: true },
  play: async ({ canvasElement }) => {
    await notKept(canvasElement)
  },
}

export const Done: Story = {
  args: { page: { answered: 10, total: 10, pair: null } },
  play: async ({ canvasElement }) => {
    await thanks(canvasElement)
  },
}

export const NoneAsked: Story = {
  args: { page: { answered: 0, total: 0, pair: null } },
  play: async ({ canvasElement }) => {
    await noneAsked(canvasElement)
  },
}

export const Unavailable: Story = {
  args: { page: null },
  play: async ({ canvasElement }) => {
    await engineOff(canvasElement)
  },
}

/** While the pair comes (#1413): the shape, said once to the reader. */
export const Opening: Story = {
  render: () => <PairwiseSkeleton />,
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('status').textContent).toBe(
      'Abrindo a página',
    )
  },
}
