import type { PanelSlider } from '@filmes/engine'
import { useId } from 'react'
import { panelDefaultField, panelField } from '#/content/session-request'
import { DJ_PANEL } from './dj-panel.copy'
import { Icon } from './kit/icon'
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

/** One slider: its name, the step it is at, the range, the words of its
 * two ends and a mark under its default step. Words only (#933): the
 * engine's numbers say nothing to the Dono. `form` false leaves its fields
 * unnamed: the Cartaz (#495) sends the panel in its text, not as fields. */
export function SliderRow({
  slider,
  step,
  onStep,
  form = true,
}: {
  slider: PanelSlider
  step: number
  onStep: (slider: string, step: number) => void
  form?: boolean
}) {
  const label = useId()
  const at = slider.steps[step - 1]
  const atDefault = step === slider.defaultStep
  return (
    <div role="group" aria-labelledby={label} className="flex flex-col gap-xs">
      <div className="flex flex-wrap items-baseline justify-between gap-x-md">
        <span id={label} className="font-display text-field-label">
          {slider.label}
        </span>
        <span aria-hidden className="text-meta font-semibold">
          {at && capitalized(at.label)}
          {atDefault && (
            <span className="font-normal text-ink-2">
              {' · '}
              {DJ_PANEL.defaultStep}
            </span>
          )}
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
        aria-valuetext={
          at &&
          (atDefault
            ? `${capitalized(at.label)}, ${DJ_PANEL.defaultStep}`
            : capitalized(at.label))
        }
        className="min-h-touch w-full cursor-pointer accent-ink"
      />
      {form && (
        <input
          type="hidden"
          name={panelDefaultField(slider.name)}
          value={slider.defaultStep}
        />
      )}
      <Scale slider={slider} />
    </div>
  )
}

/** Where a step sits under the range, as a share of its width. */
const placeOf = (slider: PanelSlider, step: number) =>
  slider.steps.length > 1 ? (step - 1) / (slider.steps.length - 1) : 0.5

/** Under the range: the default's mark where its step sits, the same on
 * every slider, then the words of the two ends, whole (never broken mid
 * word, #933). The screen reader hears the step from the slider itself. */
function Scale({ slider }: { slider: PanelSlider }) {
  const first = slider.steps[0]
  const last = slider.steps.at(-1)
  const place = placeOf(slider, slider.defaultStep)
  return (
    <div aria-hidden className="flex flex-col gap-2xs text-meta leading-tight">
      <div className="relative h-[1.25em]">
        <span
          className="absolute top-0 font-display text-label whitespace-nowrap text-ink-2 uppercase"
          style={{
            left: `${place * 100}%`,
            translate: `${-place * 100}% 0`,
          }}
        >
          ▲ {DJ_PANEL.defaultStep}
        </span>
      </div>
      <div className="flex justify-between gap-md text-ink-2">
        <span className="max-w-[45%] hyphens-auto">{first?.label}</span>
        <span className="max-w-[45%] text-right hyphens-auto">
          {last?.label}
        </span>
      </div>
    </div>
  )
}

/** The line above Recomendar: the steps off the default, the Climas and
 * the tags ("Painel: Desconhecido · leve · só heist"). A link to the panel before the JavaScript; then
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
      {/* Named, so it reads as a setting that opens (#966). */}
      <span className="truncate">{DJ_PANEL.summary(text)}</span>
    </a>
  )
}
