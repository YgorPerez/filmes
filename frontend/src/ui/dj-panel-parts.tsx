import { controlValues } from '#/content/form-fields'
import type { PanelSlider } from '@filmes/engine'
import { useId, type CSSProperties } from 'react'
import { panelDefaultField, panelField } from '#/content/session-request'
import { DJ_PANEL } from './dj-panel.copy'
import { capitalized } from './preset-summary'

/** The step of each slider, by its name in code. */
export type PanelSteps = Readonly<Record<string, number>>

type SliderRowProps = {
  slider: PanelSlider
  step: number
  onStep: (slider: string, step: number) => void
  form?: boolean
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
}: SliderRowProps) {
  const label = useId()
  const at = slider.steps[step - 1]
  const atDefault = step === slider.defaultStep
  return (
    <div
      role="group"
      ref={
        form
          ? controlValues({
              [panelDefaultField(slider.name)]: slider.defaultStep,
            })
          : undefined
      }
      aria-labelledby={label}
      className="flex flex-col gap-xs pb-lg"
    >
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
        aria-label={spokenName(slider.label)}
        aria-valuetext={
          at &&
          (atDefault
            ? `${capitalized(at.label)}, ${DJ_PANEL.defaultStep}`
            : capitalized(at.label))
        }
        className="panel-range min-h-touch w-full cursor-pointer"
        style={fillOf(slider, step)}
      />
      <Scale slider={slider} />
    </div>
  )
}

/** Where a step sits under the range, as a share of its width. */
const placeOf = (slider: PanelSlider, step: number) =>
  slider.steps.length > 1 ? (step - 1) / (slider.steps.length - 1) : 0.5

/** The slider's name as a screen reader says it (#971): its régua with
 * the two ends joined by "ou", never the arrow read aloud. */
const spokenName = (label: string) => label.replace(/\s*↔\s*/u, ' ou ')

/** The ink of the track (#971): from the default's step to the chosen
 * one, whichever side, so a two-sided scale never reads as progress; none
 * at the default. */
const fillOf = (slider: PanelSlider, step: number) => {
  const from = placeOf(slider, slider.defaultStep)
  const to = placeOf(slider, step)
  return {
    '--fill-from': String(Math.min(from, to)),
    '--fill-to': String(Math.max(from, to)),
  } as CSSProperties
}

/** Under the range: a tick where the default's step sits, the same on
 * every slider, then the words of the two ends, whole (never broken mid
 * word, #933). The word "padrão" was written under all seven sliders; the
 * tick and the track's ink, which starts at the default (#971), say it in
 * less room (#1035), and the screen reader hears "padrão" in the slider's
 * value. The range is a touch target taller than its track: the scale
 * climbs into the space under the thumb, and the row ends with room before
 * the next slider's title, so the end words read as this slider's (#1097). */
function Scale({ slider }: { slider: PanelSlider }) {
  const first = slider.steps[0]
  const last = slider.steps.at(-1)
  const place = placeOf(slider, slider.defaultStep)
  return (
    <div
      aria-hidden
      className="pointer-events-none -mt-4 flex flex-col gap-1 text-caption leading-tight"
    >
      <div className="relative h-1.5">
        <span
          className="absolute top-0 h-1.5 w-0.5 rounded-full bg-line-strong"
          style={{
            left: `${place * 100}%`,
            translate: `${-place * 100}% 0`,
          }}
        />
      </div>
      <div className="flex justify-between gap-3 text-fg-2">
        <span className="max-w-[45%] hyphens-auto">{first?.label}</span>
        <span className="max-w-[45%] text-right hyphens-auto">
          {last?.label}
        </span>
      </div>
    </div>
  )
}
