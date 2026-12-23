import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { MODEL } from '../billboard.fixture'
import { SessionEditScreen } from '../new-session'
import { onScreen } from './screen.fixture'
import {
  MOODS,
  OPEN_SESSION,
  PEOPLE,
  POPULAR_TAGS,
} from './session-samples.fixture'

// `/sessoes/$sessao/pedido`, Editar o pedido on Pedir filme's one screen
// (#2980): tonight's request, with Bruno and Iara as Presentes.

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
      kind: 'film',
    },
  },
} satisfies Meta<typeof SessionEditScreen>

export const Web: StoryObj<typeof SessionEditScreen> = {
  // Its Combobox draws its parts on demand (`ds/combobox.tsx`): the story
  // ends once they are in (hidden ones too), or they arrive while the next story draws.
  play: async ({ canvasElement }) => {
    await waitFor(() =>
      expect(canvasElement.querySelectorAll('[role=combobox]')).toHaveLength(2),
    )
  },
}

/** One tap on another time: the bar says what goes in and what goes out,
 * and Mais ajustes, untouched, what the request already had. */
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
    await userEvent.click(page.getByText('Mais ajustes'))
    await expect(page.getByText('1 ajuste')).toBeVisible()
    await expect(
      page.getByText('ninguém viu · nota 7+', { exact: false }),
    ).toBeVisible()
    await waitFor(() =>
      expect(canvasElement.querySelectorAll('[role=combobox]')).toHaveLength(2),
    )
  },
}

/** Refused for a field inside Mais ajustes: it opens on it. */
export const Refused: StoryObj<typeof SessionEditScreen> = {
  args: { refusal: 'quantos' },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await waitFor(() =>
      expect(page.getByLabelText(/^Quantos filmes/u)).toHaveFocus(),
    )
    const group = page.getByRole('region', { name: 'Como o grupo escolhe' })
    await expect(within(group).getByRole('alert')).toBeVisible()
    await waitFor(() =>
      expect(canvasElement.querySelectorAll('[role=combobox]')).toHaveLength(2),
    )
  },
}
