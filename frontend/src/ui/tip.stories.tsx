// The Dica (#1179): each of the three steps, the film that came out, and
// the two ways no film does.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { TipScreen } from './tip'
import {
  TIP_DONE,
  TIP_FILM,
  TIP_MOOD,
  TIP_NONE,
  TIP_START,
  TIP_WHERE,
} from './tip.fixture'

const meta = {
  component: TipScreen,
  // Each link and button a finger can hit (#922).
  parameters: { tapTargets: true },
  args: { page: TIP_START },
} satisfies Meta<typeof TipScreen>

export default meta

type Story = StoryObj<typeof meta>

const href = (canvasElement: HTMLElement, name: string) =>
  within(canvasElement).getByRole('link', { name }).getAttribute('href')

export const FilmOrShow: Story = {
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('link', { name: 'Série' }),
    ).toHaveAttribute('href', '/dica?tipo=serie')
    await expect(within(canvasElement).getByText('1 de 3')).toBeVisible()
    await expect(href(canvasElement, 'Filme')).toBe('/dica?tipo=filme')
  },
}

/** Each step is a link that adds its choice to the address. */
export const Mood: Story = {
  args: { page: TIP_MOOD },
  play: async ({ canvasElement }) => {
    await expect(href(canvasElement, 'Tanto faz')).toBe(
      '/dica?tipo=filme&clima=tanto-faz',
    )
    await expect(href(canvasElement, 'pra pensar')).toBe(
      '/dica?tipo=filme&clima=pra+pensar',
    )
  },
}

export const Where: Story = {
  args: { page: TIP_WHERE },
  play: async ({ canvasElement }) => {
    await expect(href(canvasElement, 'No que a Casa do Bruno tem')).toBe(
      '/dica?tipo=filme&clima=leve&onde=casa%3Acasa-do-bruno',
    )
    await expect(href(canvasElement, 'Netflix')).toBe(
      '/dica?tipo=filme&clima=leve&onde=8',
    )
    await expect(href(canvasElement, 'Começar de novo')).toBe('/dica')
  },
}

export const Film: Story = {
  args: { page: TIP_FILM },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByRole('link', { name: 'Outra' })).toBeVisible()
    await expect(
      canvas.getByText('Porque você gosta de Helena Prado'),
    ).toBeVisible()
    await expect(href(canvasElement, 'As Horas Lentas')).toBe(
      '/filme/tt9000101',
    )
    await expect(canvas.getByText('está na sua lista do filmes')).toBeVisible()
    await expect(
      canvas.getByText(/Filme · leve · Casa do Bruno/u),
    ).toBeVisible()
    // "Outra" carries the films already given.
    await expect(href(canvasElement, 'Outra')).toBe(
      '/dica?tipo=filme&clima=leve&onde=casa%3Acasa-do-bruno&fora=tt9000101',
    )
    await expect(href(canvasElement, 'Abrir uma Sessão com este')).toBe(
      '/sessoes/nova?parecido=tt9000101',
    )
    await expect(
      canvas.getByRole('button', { name: 'Quero ver' }).closest('form'),
    ).toHaveAttribute('action', '/filme/tt9000101/acao')
  },
}

/** No film passed: it says so, with no "Outra". */
export const NoFilm: Story = {
  args: { page: TIP_NONE },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText('Nenhum filme passou')).toBeVisible()
    await expect(canvas.queryByRole('link', { name: 'Outra' })).toBeNull()
  },
}

/** "Outra" until none is left. */
export const AllGiven: Story = {
  args: { page: TIP_DONE },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText('Acabaram as dicas de hoje'),
    ).toBeVisible()
  },
}
