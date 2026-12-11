// The Hoje screens' frame: the room, the column and the way back.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect } from 'storybook/test'
import { ACTION_BAR, STEP_FORM } from './new-session'
import { SessionFrame } from './session-frame'
import { AppShell } from './shell'

const meta = {
  component: SessionFrame,
  args: {
    back: 'Sessões',
    backTo: '/sessoes',
    children: (
      <>
        <h1 className="text-display font-stretch-condensed">Nova Sessão</h1>
        <p className="text-body-m text-fg-2">O conteúdo da tela vem aqui.</p>
      </>
    ),
  },
} satisfies Meta<typeof SessionFrame>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}

/** A short step of Pedir filme in the app's shell: the bar sits at the
 * window's foot, not under the step with empty room below it (#1532). */
export const ShortStepBarAtFoot: Story = {
  parameters: { layout: 'fullscreen' },
  render: (args) => (
    <AppShell
      owner={{
        name: 'Bruno',
        person: 'bruno',
        admin: false,
        email: 'bruno@example.org',
      }}
      path="/sessoes/nova"
      alert={null}
    >
      <SessionFrame back={args.back} backTo={args.backTo}>
        <form aria-label="Pedir filme" className={STEP_FORM}>
          <h1 className="text-display font-stretch-condensed">
            Filme ou série?
          </h1>
          <div data-action-bar="" className={ACTION_BAR}>
            <button type="button">Continuar</button>
          </div>
        </form>
      </SessionFrame>
    </AppShell>
  ),
  play: async ({ canvasElement }) => {
    const bar = canvasElement.querySelector('[data-action-bar]') as Element
    const { bottom } = bar.getBoundingClientRect()
    await expect(Math.round(bottom)).toBe(window.innerHeight)
  },
}
