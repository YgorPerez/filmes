import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { MODEL } from '../billboard.fixture'
import { SessionEditScreen } from '../new-session'
import { onScreen } from './screen.fixture'
import {
  LISTS,
  MOODS,
  OPEN_SESSION,
  PEOPLE,
  POPULAR_TAGS,
} from './session-samples.fixture'

// `/sessoes/$sessao/pedido`, Editar o pedido on O que assistir?'s screen
// (#2980, #3191): tonight's request, with Bruno and Iara as Presentes.

export default {
  title: 'Screens/EditarPedido',
  component: SessionEditScreen,
  ...onScreen(`/sessoes/${OPEN_SESSION.id}/pedido`),
  args: {
    id: OPEN_SESSION.id,
    page: {
      id: OPEN_SESSION.id,
      fields: {
        moods: ['leve'],
        request: 'algo leve pra hoje',
        maxDuration: 125,
        minRating: 7,
      },
      attendees: ['bruno', 'iara'],
      people: PEOPLE,
      moods: MOODS,
      noMoods: ['tenso', 'pra chorar'],
      ours: { household: null, offered: null },
      sliders: MODEL.panelSliders,
      popularTags: POPULAR_TAGS,
      lists: LISTS,
      kind: 'film',
    },
  },
} satisfies Meta<typeof SessionEditScreen>

export const Web: StoryObj<typeof SessionEditScreen> = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await waitFor(() =>
      expect(page.getByText('Nada mudou ainda.')).toBeVisible(),
    )
    await expect(
      page.getByRole('button', { name: /^Limites .*nota 7\+/u }),
    ).toBeVisible()
  },
}

/** One tap on another time: the bar says what goes in and what goes out. */
export const Changed: StoryObj<typeof SessionEditScreen> = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await waitFor(() =>
      expect(page.getByText('Nada mudou ainda.')).toBeVisible(),
    )
    await userEvent.click(page.getByRole('button', { name: '1h30' }))
    await waitFor(() =>
      expect(page.getByText('Entra: até 1h30. Sai: até 2h05.')).toBeVisible(),
    )
  },
}

/** Refused for a field of a row: its page opens on it. */
export const Refused: StoryObj<typeof SessionEditScreen> = {
  args: { refusal: 'quantos' },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    const tuning = within(
      await page.findByRole('dialog', { name: 'Ajuste fino da lista' }),
    )
    await waitFor(() =>
      expect(tuning.getByLabelText(/^Quantos títulos/u)).toHaveFocus(),
    )
    await expect(tuning.getByRole('alert')).toBeVisible()
  },
}
