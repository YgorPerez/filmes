import type { PanelSlider } from '@filmes/engine'
import { useId } from 'react'
import { panelDefaultField, panelField } from '#/content/session-request'
import { DJ_PANEL } from './dj-panel.copy'
import { Icon } from './kit/icon'
import { PressedPill } from './kit/pressed-pill'
import { capitalized, movedSteps } from './preset-summary'
import { SEED_GRID } from './seed-grid.copy'
import { tagsSummary, type TagChip } from './tag-chips'

// The Painel's pieces the Cartaz shows too (#495): a slider and the summary
// line. Apart from `dj-panel`, so the Cartaz does not load the tag picker
// and the rest of the new Session's Painel (#898).

/** The step of each slider, by its name in code. */
export type PanelSteps = Readonly<Record<string, number>>

/** The summary line's items: the steps off the default ("Desconhecido"),
 * then the Climas checked, then the tags ("só heist"), then the films of
 * the Parecido ("parecidos com X e Y", #499). */
function panelSummary(
  sliders: readonly PanelSlider[],
  steps: PanelSteps,
  moods: readonly string[],
  tags: readonly TagChip[],
  similar: readonly string[],
): string[] {
  return [
    ...movedSteps(sliders, steps),
    ...moods,
    ...tagsSummary(tags),
    ...(similar.length > 0 ? [SEED_GRID.summary(similar)] : []),
  ]
}

/** A step's number as the engine uses it: "+1", "0", "−0,5". */
const numberOf = (value: number) => {
  const text = Math.abs(value).toLocaleString('pt-BR')
  return value > 0 ? `+${text}` : value < 0 ? `−${text}` : text
}

/** One slider: its name, the step it is at, the range, each step's label
 * and number. `form` false leaves its fields unnamed: the Cartaz (#495)
 * sends the panel in its text, not as fields. */
export function SliderRow({
  slider,
  step,
  ends,
  onStep,
  form = true,
}: {
  slider: PanelSlider
  step: number
  /** The Climas that are steps of this slider: its two-ended chip. */
  ends: readonly string[]
  onStep: (slider: string, step: number) => void
  form?: boolean
}) {
  const label = useId()
  const at = slider.steps[step - 1]
  return (
    <div role="group" aria-labelledby={label} className="flex flex-col gap-xs">
      <div className="flex items-baseline justify-between gap-md">
        <span id={label} className="font-display text-field-label">
          {slider.label}
        </span>
        <span aria-hidden className="text-meta font-semibold">
          {at && capitalized(at.label)}
        </span>
      </div>
      <input
        type="range"
        name={form ? panelField(slider.name) : undefined}
        min={1}
        max={slider.steps.length}
        step={1}
        value={step}
        onChange={(e) => onStep(slider.name, Number(e.target.value))}
        aria-labelledby={label}
        aria-valuetext={at && capitalized(at.label)}
        className="min-h-touch w-full cursor-pointer accent-ink"
      />
      {form && (
        <input
          type="hidden"
          name={panelDefaultField(slider.name)}
          value={slider.defaultStep}
        />
      )}
      <Ticks slider={slider} step={step} />
      <Ends slider={slider} step={step} ends={ends} onStep={onStep} />
    </div>
  )
}

/** Each step's label and number under the slider, the default marked;
 * the screen reader hears the step from the slider itself. */
function Ticks({ slider, step }: { slider: PanelSlider; step: number }) {
  return (
    <ol
      aria-hidden
      className="grid grid-cols-5 gap-xs text-center text-meta leading-tight [overflow-wrap:anywhere]"
    >
      {slider.steps.map((s) => (
        <li
          key={s.step}
          className={s.step === step ? 'font-bold text-ink' : 'text-ink-2'}
        >
          <span className="block">{s.label}</span>
          <span className="block tabular-nums">{numberOf(s.value)}</span>
          {s.step === slider.defaultStep && (
            <span className="block font-display text-label uppercase">
              {DJ_PANEL.defaultStep}
            </span>
          )}
        </li>
      ))}
    </ol>
  )
}

/** The two-ended chip: a pill per Clima that is a step of the slider,
 * pressed while the slider is there; pressed again, the slider goes back
 * to its default. */
function Ends({
  slider,
  step,
  ends,
  onStep,
}: {
  slider: PanelSlider
  step: number
  ends: readonly string[]
  onStep: (slider: string, step: number) => void
}) {
  const named = new Set(ends)
  const steps = slider.steps.filter((s) => named.has(s.label))
  if (steps.length === 0) return null
  return (
    <div className="flex flex-wrap justify-between gap-sm">
      {steps.map((end) => (
        <PressedPill
          key={end.label}
          pressed={step === end.step}
          onChange={(pressed) =>
            onStep(slider.name, pressed ? end.step : slider.defaultStep)
          }
        >
          {end.label}
        </PressedPill>
      ))}
    </div>
  )
}

/** The line above Recomendar: the steps off the default, the Climas and
 * the tags ("Desconhecido · leve · só heist"). A link to the panel before the JavaScript; then
 * it opens the panel (a sheet on a phone). */
export function DjSummary({
  panel,
  sliders,
  steps,
  moods,
  tags = [],
  similar = [],
  onOpen,
}: {
  /** The panel's id. */
  panel: string
  sliders: readonly PanelSlider[]
  steps: PanelSteps
  /** The Climas checked. */
  moods: readonly string[]
  /** The tag chips. */
  tags?: readonly TagChip[]
  /** The films of the Parecido, by their labels (#499). */
  similar?: readonly string[]
  onOpen?: () => void
}) {
  const summary = panelSummary(sliders, steps, moods, tags, similar)
  const text = summary.length > 0 ? summary.join(' · ') : DJ_PANEL.allDefault
  return (
    <a
      href={`#${panel}`}
      onClick={
        onOpen &&
        ((e) => {
          e.preventDefault()
          onOpen()
        })
      }
      aria-label={DJ_PANEL.open(text)}
      className="flex min-h-touch min-w-0 items-center gap-sm text-meta font-semibold text-ink"
    >
      <Icon name="tools" className="size-4 shrink-0" />
      <span className="truncate">{text}</span>
    </a>
  )
}
