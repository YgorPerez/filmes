// The Hoje marks: the number, the state words, the cover, the request.
import type { Meta, StoryObj } from '@storybook/react-vite'
import {
  AppPickSeal,
  FilmCover,
  NewSticker,
  PriceSticker,
  ShelfLabel,
  Sticker,
} from './session-marks'
import { expect, userEvent, within } from 'storybook/test'
import { TapeCase } from './kit/tape-case'

function Marks() {
  return (
    <div className="flex flex-col gap-6 bg-canvas p-4 font-ui text-fg">
      <ShelfLabel
        items={['Vocês dois', 'até 2h05', 'leve']}
        note="algo leve pra hoje"
        added={['chegou a Ana']}
        tag="v2"
      />
      <div className="flex flex-wrap items-center gap-2">
        <PriceSticker>1</PriceSticker>
        <PriceSticker compact>2</PriceSticker>
        <NewSticker />
        <AppPickSeal />
        <Sticker kind="swap">trocar</Sticker>
        <Sticker kind="yes">sim</Sticker>
        <Sticker kind="seen">já vi</Sticker>
      </div>
      <div className="flex gap-3">
        <FilmCover
          poster={null}
          title="As Horas Lentas"
          sizes="96px"
          className="w-24"
        />
        <FilmCover
          poster={null}
          title="Maré Baixa"
          sizes="40px"
          className="w-10"
        />
        <TapeCase cover={<span>Vento Norte</span>} className="w-24" />
      </div>
    </div>
  )
}

const meta = { component: Marks } satisfies Meta<typeof Marks>

export default meta
type Story = StoryObj<typeof meta>

/** One acrescentar shows as it is, with no fold. */
export const All: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText('anotação: “chegou a Ana”')).toBeVisible()
    await expect(canvas.queryByText('pedido anterior')).toBeNull()
  },
}

/** Two acrescentares, quiet lines and no chips (#1352): the last shows,
 * the earlier folds behind "pedido anterior", after it (#1092). One the
 * label already says (the duration) is left out. */
export const EarlierAdditions: Story = {
  render: () => (
    <ShelfLabel
      note="algo leve pra hoje"
      items={['Vocês dois', 'até 1h40', 'leve']}
      added={['chegou a Ana', 'nada de terror', 'algo até 1h40']}
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText('anotação: “nada de terror”')).toBeVisible()
    await expect(canvas.getByText('anotação: “chegou a Ana”')).not.toBeVisible()
    await expect(
      canvas.getByText('anotação: “nada de terror”').closest('details'),
    ).toBeNull()
    await expect(canvas.queryByText(/algo até 1h40/u)).toBeNull()
    await userEvent.click(canvas.getByText('pedido anterior'))
    await expect(canvas.getByText('anotação: “chegou a Ana”')).toBeVisible()
  },
}
