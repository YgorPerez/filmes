// What Nova Sessão and Editar o pedido share (#933): Filme ou série, the
// Clima chips on the page with "Ajustar o Painel" under them, and the
// Painel. In the edit, the kind is the Session's, without a choice.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { usePanel } from './dj-panel'
import { DJ_PANEL } from './dj-panel.copy'
import { ERA, POPULARITY, DISCOVERY } from './dj-panel.fixture'
import { RequestChoices } from './request-choices'
import { REQUEST_CHOICES } from './request-choices.copy'
import { SESSIONS } from './sessions.copy'
import { startingTags } from './tag-chips'
import { POPULAR_TAGS, searchFixtureTags } from './tag-picker.fixture'

const SLIDERS = [POPULARITY, ERA, DISCOVERY]
const MOODS = ['leve', 'pra rir', 'tenso', 'conhecido', 'desconhecido']

/** The choices in a form, the Painel's state held as the form holds it. */
function Held({
  kind,
  kindFixed,
  moods,
  panel,
  tags,
}: {
  kind: 'film' | 'show'
  kindFixed?: boolean
  moods?: string[]
  panel?: Record<string, number>
  tags?: { tags?: string[]; onlyTags?: string[] }
}) {
  const state = usePanel(SLIDERS, panel, moods, () =>
    startingTags(tags ?? {}, POPULAR_TAGS),
  )
  return (
    <form aria-label="Pedido" className="flex flex-col gap-3xl pb-30">
      <RequestChoices
        kind={kind}
        kindFixed={kindFixed}
        moods={MOODS}
        chosen={moods}
        sliders={SLIDERS}
        tags={{ popular: POPULAR_TAGS, search: searchFixtureTags }}
        panel={state}
        live
      />
    </form>
  )
}

const meta = {
  component: Held,
  args: { kind: 'film' },
} satisfies Meta<typeof Held>

export default meta

type Story = StoryObj<typeof meta>

/** Nova Sessão: the kind to choose, the Climas on the page with no chip
 * for a slider's step, and the button that opens the Painel. */
export const NewSession: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('radio', { name: SESSIONS.form.kinds.filme }),
    ).toBeChecked()
    const climas = within(
      canvas.getByRole('region', { name: SESSIONS.form.moods }),
    )
    await expect(climas.getByRole('checkbox', { name: 'leve' })).toBeEnabled()
    await expect(
      climas.queryByRole('checkbox', { name: 'desconhecido' }),
    ).toBeNull()
    await userEvent.click(climas.getByRole('link', { name: DJ_PANEL.adjust }))
    await expect(
      canvas.getByRole('slider', { name: 'Conhecido ou Desconhecido' }),
    ).toBeVisible()
  },
}

/** Editar o pedido: the Session's kind as words, the Climas and the
 * Painel at the version's steps, a tag picked. */
export const Edit: Story = {
  args: {
    kind: 'show',
    kindFixed: true,
    moods: ['leve'],
    panel: { era: 4 },
    tags: { tags: ['heist'] },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByText(new RegExp(REQUEST_CHOICES.kindFixed, 'u')),
    ).toBeVisible()
    await expect(canvas.queryByRole('radio')).toBeNull()
    await expect(
      canvas.getByRole('link', { name: DJ_PANEL.adjust }).nextElementSibling,
    ).toHaveTextContent('Clássico · assalto')
  },
}
