import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, waitFor } from 'storybook/test'
import { MODEL } from '../billboard.fixture'
import { SessionEditScreen } from '../new-session'
import { onScreen } from './screen.fixture'
import {
  MOODS,
  OPEN_SESSION,
  PEOPLE,
  POPULAR_TAGS,
} from './session-samples.fixture'

// `/sessoes/$sessao/pedido`, Editar o pedido (#933): tonight's request, with
// Bruno and Iara as Presentes.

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
