// What Nova Sessão and Editar o pedido share (#933, #1157): Filme ou
// série on top of the card, then the Programas and the Climas as one
// group of chips, with "Salvar como Programa" at its end. In the edit,
// the kind is the Session's, without a choice.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { ERA, POPULARITY, DISCOVERY } from './dj-panel.fixture'
import { Option } from './kit/option'
import { Duration } from './request-fields'
import { RequestChoices } from './request-choices'
import { REQUEST_CHOICES } from './request-choices.copy'
import { SESSIONS } from './sessions.copy'

const SLIDERS = [POPULARITY, ERA, DISCOVERY]
const MOODS = ['leve', 'pra rir', 'tenso', 'conhecido', 'desconhecido']

/** The choices in a form, as the two screens hold them. */
function Held({
  kind,
  kindFixed,
  moods,
  programs = false,
}: {
  kind: 'film' | 'show'
  kindFixed?: boolean
  moods?: string[]
  programs?: boolean
}) {
  return (
    <form aria-label="Pedido" className="flex flex-col gap-3xl">
      <RequestChoices
        kind={kind}
        kindFixed={kindFixed}
        moods={MOODS}
        chosen={moods}
        sliders={SLIDERS}
        programs={
          programs && (
            <Option type="checkbox" name="programa" value="Encontro">
              Encontro
            </Option>
          )
        }
        time={<Duration maxDuration={120} />}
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

/** Nova Sessão: the kind to choose on top, the Programas before the
 * Climas, and no chip for a Clima that is a slider's step. */
export const NewSession: Story = {
  args: { programs: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('radio', { name: SESSIONS.form.kinds.filme }),
    ).toBeChecked()
    const card = within(
      canvas.getByRole('region', { name: SESSIONS.form.choices }),
    )
    const chips = card.getAllByRole('checkbox')
    await expect(chips[0]).toHaveAccessibleName('Encontro')
    await expect(card.getByRole('checkbox', { name: 'leve' })).toBeEnabled()
    await expect(
      card.queryByRole('checkbox', { name: 'desconhecido' }),
    ).toBeNull()
  },
}

/** Editar o pedido: the Session's kind as words and the version's Clima
 * marked. */
export const Edit: Story = {
  args: { kind: 'show', kindFixed: true, moods: ['leve'] },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByText(new RegExp(REQUEST_CHOICES.kindFixed, 'u')),
    ).toBeVisible()
    await expect(canvas.queryByRole('radio')).toBeNull()
    await expect(canvas.getByRole('checkbox', { name: 'leve' })).toBeChecked()
  },
}
