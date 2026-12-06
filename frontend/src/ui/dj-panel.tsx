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
import { DJ_PANEL } from './dj-panel.copy'
import { Option } from './kit/option'
import type { TagAnswer } from '#/platform/catalog-search'
import { useTagChips, type TagChip } from './tag-chips'
import { SliderRow, type PanelSteps } from './dj-panel-parts'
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
