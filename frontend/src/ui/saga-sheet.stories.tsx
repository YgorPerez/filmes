// The saga's sheet (#1513): step 1, which films she saw, the covers all
// marked; step 2, a Nota for each, one at a time. The runner shows it on
// the phone (from the bottom, full height) and on the desktop (a box in
// the middle).
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, within } from 'storybook/test'
import type { SagaChoice } from '#/content/sagas'
import { SagaSheet, useSagaMarks } from './saga-sheet'
import { SAGA_SHEET as COPY } from './saga-sheet.copy'

const ACTION = '/galeria/avaliar/saga'

const CAIS: SagaChoice = {
  id: 'Q2',
  label: 'Trilogia do Cais',
  films: [
    { id: 'tt1', title: 'Cais', year: 2015, seen: false, poster: null },
    { id: 'tt2', title: 'Cais 2', year: 2017, seen: false, poster: null },
    { id: 'tt3', title: 'Cais 3', year: 2019, seen: true, poster: null },
    { id: 'tt4', title: 'Cais: O Fim', year: 2022, seen: false, poster: null },
  ],
}

function Opened({
  saga,
  name,
  saveFailed = false,
  onClose,
}: {
  saga: SagaChoice
  name?: string
  saveFailed?: boolean
  onClose: () => void
}) {
  const marks = useSagaMarks(saga)
  return (
    <SagaSheet
      saga={saga}
      action={ACTION}
      name={name}
      saveFailed={saveFailed}
      onClose={onClose}
      marks={marks}
    />
  )
}

const meta = {
  component: Opened,
  parameters: { axe: true, tapTargets: true },
  args: { saga: CAIS, onClose: fn() },
} satisfies Meta<typeof Opened>

export default meta

type Story = StoryObj<typeof meta>

const sheet = () =>
  within(document.body).getByRole('dialog', { name: 'Trilogia do Cais' })

const posted = () =>
  new FormData(
    document.querySelector<HTMLFormElement>(`form[action="${ACTION}"]`)!,
  )

/** Step 1: every film marked; the one she has already stays marked and
 * out of the post; "Nenhum" and "Marcar todos". */
export const WhichSeen: Story = {
  play: async () => {
    const dialog = within(sheet())
    await expect(dialog.getByText(COPY.marked(4, 4))).toBeVisible()
    await expect(
      dialog.getByRole('button', { name: /Cais 3 \(2019\)/u }),
    ).toBeDisabled()
    await userEvent.click(dialog.getByRole('button', { name: 'Cais 2 (2017)' }))
    await expect(dialog.getByText(COPY.marked(3, 4))).toBeVisible()
    await expect(posted().getAll('filme')).toEqual(['tt1', 'tt4'])
    await userEvent.click(dialog.getByRole('button', { name: COPY.none }))
    await expect(dialog.getByRole('button', { name: COPY.next })).toBeDisabled()
    await expect(dialog.getByText(COPY.nothing)).toBeVisible()
    await userEvent.click(dialog.getByRole('button', { name: COPY.all }))
    await expect(posted().getAll('filme')).toEqual(['tt1', 'tt2', 'tt4'])
  },
}

/** Step 2: one film at a time; a Nota goes to the next, "Pular" skips, and
 * Gravar posts the marked films with the Notas given. */
export const RateOneByOne: Story = {
  play: async () => {
    const dialog = within(sheet())
    await userEvent.click(
      dialog.getByRole('button', { name: 'Cais: O Fim (2022)' }),
    )
    await userEvent.click(dialog.getByRole('button', { name: COPY.next }))
    await expect(dialog.getByText(COPY.rateStep)).toBeVisible()
    await expect(
      dialog.getByRole('button', { name: COPY.saveBare }),
    ).toBeVisible()
    await expect(dialog.getByText(COPY.position(1, 2))).toBeVisible()
    await userEvent.click(dialog.getByRole('button', { name: 'Nota 8' }))
    await expect(dialog.getByText(COPY.position(2, 2))).toBeVisible()
    await userEvent.click(dialog.getByRole('button', { name: COPY.skip }))
    await expect(dialog.getByText(COPY.ended(2, 1))).toBeVisible()
    const data = posted()
    await expect(data.get('saga')).toBe('Q2')
    await expect(data.getAll('filme')).toEqual(['tt1', 'tt2'])
    await expect(data.get('nota-tt1')).toBe('8')
    await expect(data.get('nota-tt2')).toBeNull()
    await expect(dialog.getByRole('button', { name: COPY.save })).toBeVisible()
  },
}

/** "Voltar um filme" goes back one film, with its Nota still marked; the
 * end is the summary of what Gravar records, never an empty sheet (#1559). */
export const BackOneFilm: Story = {
  play: async () => {
    const dialog = within(sheet())
    await userEvent.click(dialog.getByRole('button', { name: COPY.next }))
    await expect(
      dialog.queryByRole('button', { name: COPY.previous }),
    ).toBeNull()
    await userEvent.click(dialog.getByRole('button', { name: 'Nota 7' }))
    await expect(dialog.getByText(COPY.position(2, 3))).toBeVisible()
    await userEvent.click(dialog.getByRole('button', { name: COPY.previous }))
    await expect(dialog.getByText(COPY.position(1, 3))).toBeVisible()
    await expect(
      dialog.getByRole('button', { name: 'Nota 7' }),
    ).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(dialog.getByRole('button', { name: 'Nota 9' }))
    await userEvent.click(dialog.getByRole('button', { name: COPY.skip }))
    await userEvent.click(dialog.getByRole('button', { name: COPY.skip }))
    await expect(dialog.getByText(COPY.endStep)).toBeVisible()
    await expect(dialog.getByText(COPY.ended(3, 1))).toBeVisible()
    await expect(dialog.getByText(COPY.summaryRating(9))).toBeVisible()
    await expect(posted().get('nota-tt1')).toBe('9')
    await userEvent.click(dialog.getByRole('button', { name: COPY.previous }))
    await expect(dialog.getByText(COPY.position(3, 3))).toBeVisible()
  },
}

/** For a Pessoa sem Conta: the question says her name. */
export const ForSomeoneElse: Story = {
  args: { name: 'Luna' },
  play: async () => {
    await expect(within(sheet()).getByText(COPY.seenStep('Luna'))).toBeVisible()
  },
}

/** Gravar did not go through: said in the sheet, which stays. */
export const SaveFailed: Story = {
  args: { saveFailed: true },
  play: async () => {
    await expect(within(sheet()).getByText(COPY.saveFailed)).toBeVisible()
  },
}
