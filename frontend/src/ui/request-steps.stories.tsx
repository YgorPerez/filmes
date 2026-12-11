// The pieces of Pedir filme step by step (#1480): a step's screen with
// "Passo N de 12" and no "Tanto faz" (#1579), the way on and back, and the summary,
// a line per step that goes back to it.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, within } from 'storybook/test'
import { buttonClass } from './ds/button-class'
import { dark, light } from './ds/theme-decorators'
import { STEPS, type Step, type StepScreenId } from './request-step-lines'
import {
  StepBack,
  StepNav,
  StepScreen,
  StepSummary,
  useStepFlow,
} from './request-steps'
import { REQUEST_STEPS } from './request-steps.copy'

const { steps } = REQUEST_STEPS

/** Two steps and the summary, as the Nova Sessão lays them out. */
function Flow({
  start,
  onSummary,
}: {
  start: StepScreenId
  onSummary: (step: Step) => void
}) {
  const flow = useStepFlow(null, start)
  return (
    <form className="flex flex-col gap-xl">
      {flow.screen !== 'quem' && <StepBack flow={flow} />}
      <StepScreen
        id="quem"
        flow={flow}
        title={steps.quem.title}
        lead={steps.quem.lead}
      >
        <label className="flex min-h-11 items-center gap-sm">
          <input
            type="checkbox"
            name="presentes"
            value="bruno"
            defaultChecked
          />
          Bruno
        </label>
        <label className="flex min-h-11 items-center gap-sm">
          <input type="checkbox" name="presentes" value="iara" defaultChecked />
          Iara
        </label>
      </StepScreen>
      <StepScreen
        id="tipo"
        flow={flow}
        title={steps.tipo.title}
        lead={steps.tipo.lead}
      >
        <p>Filme</p>
      </StepScreen>
      <StepScreen id="resumo" flow={flow} title={REQUEST_STEPS.summary.title}>
        <StepSummary
          lines={
            Object.fromEntries(
              STEPS.map((s) => [s, s === 'quem' ? 'Você e Iara' : null]),
            ) as Record<Step, string | null>
          }
          onGo={(step) => {
            onSummary(step)
            flow.go(step)
          }}
        />
      </StepScreen>
      {flow.screen !== 'resumo' && (
        <StepNav
          flow={flow}
          now={
            <button
              type="submit"
              className={buttonClass({ variant: 'secondary' })}
            >
              {REQUEST_STEPS.now}
            </button>
          }
        />
      )}
    </form>
  )
}

const meta = {
  parameters: { axe: true, tapTargets: true },
  component: Flow,
  args: { start: 'quem', onSummary: fn() },
  decorators: [light],
} satisfies Meta<typeof Flow>

export default meta

type Story = StoryObj<typeof meta>

/** The first step: "Passo 1 de 12" and no way back; no step has a
 * "Tanto faz" of its own (#1579). */
export const FirstStep: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText(REQUEST_STEPS.place(1, 12))).toBeVisible()
    await expect(
      canvas.queryByRole('button', { name: REQUEST_STEPS.back }),
    ).toBeNull()
    await expect(
      canvas.queryByRole('button', { name: REQUEST_STEPS.any }),
    ).toBeNull()
    await userEvent.click(
      canvas.getByRole('button', { name: REQUEST_STEPS.next }),
    )
    await expect(
      canvas.getByRole('heading', { name: steps.tipo.title }),
    ).toBeVisible()
    await expect(
      canvas.queryByRole('button', { name: REQUEST_STEPS.any }),
    ).toBeNull()
    await userEvent.click(
      canvas.getByRole('button', { name: REQUEST_STEPS.back }),
    )
    await expect(
      canvas.getByRole('heading', { name: steps.quem.title }),
    ).toBeVisible()
  },
}

export const FirstStepDark: Story = { decorators: [dark] }

/** The summary: the steps set first, the ones left as "tanto faz" folded
 * in one line (#1593), and a tap goes back to that step. */
export const Summary: Story = {
  args: { start: 'resumo' },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText(REQUEST_STEPS.summaryPlace)).toBeVisible()
    await expect(
      canvas.getByRole('heading', { name: REQUEST_STEPS.summary.title }),
    ).toBeVisible()
    // The query counts the lines in the closed fold too: Chromium hides
    // them with content-visibility, which the role query does not read.
    const shown = () =>
      canvas
        .getAllByRole('button', { name: /\. Mudar$/u })
        .filter((line) => line.closest('details:not([open])') === null)
    await expect(shown()).toHaveLength(1)
    await userEvent.click(
      canvas.getByText(REQUEST_STEPS.summary.more(STEPS.length - 1)),
    )
    await expect(shown()).toHaveLength(STEPS.length)
    await userEvent.click(
      canvas.getByRole('button', {
        name: REQUEST_STEPS.summary.change(steps.quem.line, 'Você e Iara'),
      }),
    )
    await expect(args.onSummary).toHaveBeenCalledWith('quem')
    await expect(
      canvas.getByRole('heading', { name: steps.quem.title }),
    ).toBeVisible()
  },
}
