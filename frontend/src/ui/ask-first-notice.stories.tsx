import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, within } from 'storybook/test'
import { ASKING, AskFirstNotice } from './ask-first-notice'
import { dark } from './ds/theme-decorators'
import farolBackdrop from './fixture-posters/tt9000101-backdrop.svg?url'
import { frameClass } from './player-frame'

// Her language does not play here now (#3319): nothing plays before she says what happens.

const app = {
  href: '/filme/tt9000101#player',
  continueInApp: (plain: string) => Promise.resolve(plain),
}

const meta = {
  title: 'Finder/Ask before another language',
  component: AskFirstNotice,
  decorators: [
    (Story) => (
      <div className={frameClass + ASKING}>
        <Story />
      </div>
    ),
    dark,
  ],
  args: {
    backdrop: farolBackdrop,
    asked: {
      language: 'de',
      picked: false,
      waiting: true,
      choose: fn(),
      app: undefined,
      motor: undefined,
    },
  },
} satisfies Meta<typeof AskFirstNotice>
export default meta
type Story = StoryObj<typeof meta>

/** An iPhone, where neither the app nor the Motor exists. */
export const TwoWays: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('alertdialog', {
        name: 'Nenhum arquivo toca em alemão agora.',
      }),
    ).toHaveFocus()
    await expect(canvas.queryByRole('link')).toBeNull()
    await userEvent.tab()
    await userEvent.keyboard('{Enter}')
    await expect(args.asked.choose).toHaveBeenLastCalledWith('another')
    await userEvent.tab()
    await userEvent.keyboard(' ')
    await expect(args.asked.choose).toHaveBeenLastCalledWith('again')
  },
}

export const OnAndroid: Story = {
  args: { asked: { ...meta.args.asked, app } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('link', { name: 'Abrir no app' }),
    ).toBeVisible()
    // Nothing is cut: the frame is as tall as what it says.
    const frame = canvas.getByRole('alertdialog').parentElement!
    await expect(frame.scrollHeight).toBeLessThanOrEqual(frame.clientHeight)
  },
}

export const OnAComputer: Story = {
  args: {
    asked: { ...meta.args.asked, language: 'pt', motor: '/motor.msi' },
  },
}

/** Nobody could read the file's tracks, so the converter is not asked again. */
export const WithoutWaiting: Story = {
  args: { asked: { ...meta.args.asked, waiting: false } },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).queryByText(/começa sozinho/)).toBeNull()
  },
}

/** The file is the one she chose, so no other was looked for. */
export const PickedByHand: Story = {
  args: { asked: { ...meta.args.asked, picked: true }, backdrop: undefined },
}
