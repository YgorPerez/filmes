import type { PanelSlider, PopularTag } from '@filmes/engine'
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import { panelDefaultField, panelField } from '#/content/session-request'
import { DJ_PANEL } from './dj-panel.copy'
import { Icon } from './kit/icon'
import { Option } from './kit/option'
import { PressedPill } from './kit/pressed-pill'
import { SEED_GRID } from './seed-grid.copy'
import type { TagAnswer } from '#/platform/catalog-search'
import { tagsSummary, useTagChips, type TagChip } from './tag-chips'
import { TagPicker } from './tag-picker'

// The Painel (#493, map #455), as the DJ of Wave: one slider per entry of
// the engine's `panelSliders()`, snapped to its 5 steps, each step with its
// label and number and the default marked, then the Clima chips. A Clima
// that is a step of a slider (conhecido, desconhecido: the label of a step
// is the Clima's name) is no chip of its own: it is one end of the slider,
// a pill that moves the slider there. Under the chips, the tag picker
// (#588). The sliders are native ranges, so a
// plain form posts them (`painel-<slider>`, next to its default) and the
// arrows move one step. On a phone, once the JavaScript runs, the panel is
// a sheet the summary line opens; elsewhere it stays in the page.

/** The step of each slider, by its name in code. */
type PanelSteps = Readonly<Record<string, number>>

const capitalized = (text: string) =>
  text.charAt(0).toUpperCase() + text.slice(1)

/** The step whose label is the Clima `mood`, if a slider has one. */
const stepOfMood = (sliders: readonly PanelSlider[], mood: string) => {
  for (const slider of sliders) {
    const at = slider.steps.find((s) => s.label === mood)
    if (at) return { slider: slider.name, step: at.step }
  }
  return null
}

/** The Climas the chips show: every one but those a slider has as a
 * step. */
const chipMoods = (sliders: readonly PanelSlider[], moods: readonly string[]) =>
  moods.filter((mood) => stepOfMood(sliders, mood) === null)

/** Each slider's step to start with: the one asked, or the one a Clima
 * asked names, or its default. */
function startingSteps(
  sliders: readonly PanelSlider[],
  panel: PanelSteps | undefined,
  moods: readonly string[] | undefined,
): PanelSteps {
  const steps: Record<string, number> = {}
  for (const slider of sliders) steps[slider.name] = slider.defaultStep
  for (const mood of moods ?? []) {
    const at = stepOfMood(sliders, mood)
    if (at) steps[at.slider] = at.step
  }
  return { ...steps, ...panel }
}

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
  const moved = sliders.flatMap((slider) => {
    const step = steps[slider.name] ?? slider.defaultStep
    const label = slider.steps[step - 1]?.label
    return step === slider.defaultStep || label === undefined
      ? []
      : [capitalized(label)]
  })
  return [
    ...moved,
    ...moods,
    ...tagsSummary(tags),
    ...(similar.length > 0 ? [SEED_GRID.summary(similar)] : []),
  ]
}

/** The panel's state: each slider's step, the tag chips (those `tags`
 * gives to start with), and whether the sheet is open. */
export function usePanel(
  sliders: readonly PanelSlider[],
  panel: PanelSteps | undefined,
  moods: readonly string[] | undefined,
  tags: () => TagChip[] = () => [],
) {
  const [steps, setSteps] = useState(() => startingSteps(sliders, panel, moods))
  const chips = useTagChips(tags)
  const [open, setOpen] = useState(false)
  const setStep = useCallback(
    (slider: string, step: number) =>
      setSteps((now) => ({ ...now, [slider]: step })),
    [],
  )
  return {
    steps,
    setStep,
    chips,
    open,
    onOpen: () => setOpen(true),
    onClose: () => setOpen(false),
  }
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

/** The sheet's classes on a phone, open and closed; none before the
 * JavaScript, when the panel stays in the page. */
const SHEET_OPEN =
  'max-[899px]:fixed max-[899px]:inset-x-0 max-[899px]:bottom-0 max-[899px]:z-40 max-[899px]:max-h-[85dvh] max-[899px]:overflow-y-auto max-[899px]:rounded-b-none max-[899px]:border-t-2 max-[899px]:border-ink'
const SHEET_CLOSED = 'max-[899px]:hidden'

/** The panel's title, and Pronto on a phone once the JavaScript runs. */
function PanelHead({
  heading,
  onClose,
}: {
  heading: string
  onClose?: () => void
}) {
  return (
    <div className="flex items-start justify-between gap-md">
      <div className="flex flex-col gap-xs">
        <h2 id={heading} className="font-display text-title">
          {DJ_PANEL.title}
        </h2>
        <p className="text-meta text-ink-2">{DJ_PANEL.lead}</p>
      </div>
      {onClose && (
        <button
          type="button"
          onClick={onClose}
          className="min-h-touch shrink-0 font-semibold min-[900px]:hidden"
        >
          {DJ_PANEL.done}
        </button>
      )}
    </div>
  )
}

/** The Clima chips, as the form had them before the panel. */
function MoodChips({
  moods,
  chosen,
}: {
  moods: readonly string[]
  chosen: readonly string[] | undefined
}) {
  const checked = new Set(chosen)
  return (
    <div
      role="group"
      aria-label={DJ_PANEL.moods}
      className="flex flex-wrap gap-sm"
    >
      {moods.map((mood) => (
        <Option
          key={mood}
          name="climas"
          value={mood}
          defaultChecked={checked.has(mood)}
        >
          {mood}
        </Option>
      ))}
    </div>
  )
}

/** The dim behind the sheet on a phone; a tap on it closes the sheet. */
const Scrim = ({ onClose }: { onClose: () => void }) => (
  <div
    aria-hidden
    onClick={onClose}
    className="fixed inset-0 z-30 bg-case/55 min-[900px]:hidden"
  />
)

export function DjPanel({
  id,
  sliders,
  moods,
  chosen,
  tags: { popular, search },
  panel: { steps, setStep: onStep, chips, open, onClose },
  live,
  seeds,
}: {
  /** For the summary line's link (`#id`). */
  id: string
  sliders: readonly PanelSlider[]
  /** Every Clima: those a slider has as a step become its ends. */
  moods: readonly string[]
  /** The Climas checked to start with. */
  chosen: readonly string[] | undefined
  /** The tag picker's popular tags and search (#588). */
  tags: {
    popular: readonly PopularTag[]
    search: (text: string) => Promise<TagAnswer>
  }
  /** The panel's state (`usePanel`). */
  panel: ReturnType<typeof usePanel>
  /** The JavaScript runs: on a phone, the panel is a sheet. */
  live: boolean
  /** The Grade de sementes, last (#499). */
  seeds?: ReactNode
}) {
  const heading = useId()
  const sheet = useRef<HTMLElement>(null)
  useEffect(() => {
    if (open) sheet.current?.focus()
  }, [open])
  const closeOnEscape = (e: KeyboardEvent) => {
    if (e.key === 'Escape') onClose()
  }
  return (
    <>
      {live && open && <Scrim onClose={onClose} />}
      <section
        id={id}
        ref={sheet}
        tabIndex={-1}
        aria-labelledby={heading}
        onKeyDown={live ? closeOnEscape : undefined}
        className={`flex scroll-mt-2xl flex-col gap-xl rounded-card border border-rule bg-surface p-xl outline-none ${live ? (open ? SHEET_OPEN : SHEET_CLOSED) : ''}`}
      >
        <PanelHead heading={heading} onClose={live ? onClose : undefined} />
        {sliders.map((slider) => (
          <SliderRow
            key={slider.name}
            slider={slider}
            step={steps[slider.name] ?? slider.defaultStep}
            ends={moods.filter((mood) =>
              slider.steps.some((s) => s.label === mood),
            )}
            onStep={onStep}
          />
        ))}
        <MoodChips moods={chipMoods(sliders, moods)} chosen={chosen} />
        <TagPicker
          popular={popular}
          chips={chips}
          search={search}
          live={live}
        />
        {seeds}
      </section>
    </>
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
