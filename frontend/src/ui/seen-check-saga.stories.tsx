// Quem já viu? by saga (#1491): the saga's one cover and, marked, its
// checked list, as the grid shows them.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { MarkedSagas, SagaTile, useSagaMarks } from './seen-check-saga'
import { SEEN_CHECK } from './seen-check.copy'
import { ROSA } from './seen-check.fixture'

function SagaCover() {
  const marks = useSagaMarks(ROSA.sagas)
  const saga = ROSA.sagas[0]!
  return (
    <div className="flex flex-col gap-lg">
      <ul className="grid w-40 grid-cols-1">
        <SagaTile
          saga={saga}
          cover={ROSA.films[1]!}
          person="rosa"
          marks={marks}
          dense={false}
        />
      </ul>
      <MarkedSagas sagas={ROSA.sagas} person="rosa" marks={marks} />
      <p>{SEEN_CHECK.marked(marks.count)}</p>
    </div>
  )
}

const meta = { component: SagaCover } satisfies Meta<typeof SagaCover>

export default meta

type Story = StoryObj<typeof meta>

/** Marked, the whole saga opens checked; Cais 2, seen, is not posted. */
export const Marked: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(
      canvas.getByRole('checkbox', {
        name: SEEN_CHECK.saga('Trilogia do Cais', 4),
      }),
    )
    await expect(
      canvas.getByRole('checkbox', { name: /Cais 2/u }),
    ).toBeDisabled()
    await expect(canvas.getByText(SEEN_CHECK.marked(3))).toBeVisible()
    await userEvent.click(canvas.getByRole('checkbox', { name: /Cais 3/u }))
    await expect(canvas.getByText(SEEN_CHECK.marked(2))).toBeVisible()
  },
}
