import { controlValues } from './session-actions'
import type { PanelSlider, PopularTag } from '@filmes/engine'
import {
  useId,
  type CSSProperties,
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import { panelDefaultField, panelField } from '#/content/session-request'
import { DJ_PANEL, stepOfMood } from './dj-panel-moods'
import { capitalized } from './group-members'
import { AppLink, Button } from './ds/button'
import { formButtonClass } from './ds/button-class'
import { InlineIcon } from './ds/icons'
import type { TagAnswer } from '#/platform/catalog-search'
import { useTagChips, TagPicker } from './tag-picker'
import { type TagChip } from './tag-chips'

/** The step of each slider, by its name in code. */
type PanelSteps = Readonly<Record<string, number>>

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

// The Painel (#493, map #455), as the DJ of Wave: one slider per entry of
// the engine's `panelSliders()`, snapped to its 5 steps, in words only with
// the default marked (#933), then the tag picker (#588) and the Grade de
// sementes. The Climas sit on the page, outside it (#933); a Clima that is
// a step of a slider (conhecido, desconhecido: the label of a step is the
// Clima's name) is no chip at all, only that step. The sliders are native
// ranges, so a plain form posts them (`painel-<slider>`, next to its
// default) and the arrows move one step. On a phone, once the JavaScript
// runs, the panel is a sheet "Ajustar o Painel" opens, its scroll kept
// inside and Pronto at its foot; elsewhere it stays in the page.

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
  'max-[899px]:fixed max-[899px]:inset-x-0 max-[899px]:bottom-0 max-[899px]:z-40 max-[899px]:max-h-[85dvh] max-[899px]:overflow-y-auto max-[899px]:overscroll-contain max-[899px]:rounded-b-none max-[899px]:pt-0 max-[899px]:pb-0'
const SHEET_CLOSED = 'max-[899px]:hidden'

/** The head's classes in the phone's sheet: stuck to its top as the
 * réguas scroll under it (#1227), on the sheet's own surface. */
const HEAD_STUCK =
  'max-[899px]:sticky max-[899px]:top-0 max-[899px]:z-10 max-[899px]:-mx-xl max-[899px]:border-b max-[899px]:border-rule max-[899px]:bg-surface max-[899px]:px-xl max-[899px]:pt-xl max-[899px]:pb-md'

/** The panel's title; in the open sheet, stuck to its top. */
function PanelHead({
  heading,
  level,
  stuck,
}: {
  heading: string
  level: 2 | 3
  stuck: boolean
}) {
  const Heading = level === 2 ? 'h2' : 'h3'
  return (
    <div className={`flex flex-col gap-xs ${stuck ? HEAD_STUCK : ''}`}>
      <Heading id={heading} className="font-display text-title">
        {DJ_PANEL.title}
      </Heading>
      <p className="text-meta text-ink-2">{DJ_PANEL.lead}</p>
    </div>
  )
}

/** Pronto at the sheet's foot, in reach of the thumb however far the
 * Dono scrolled (#933); only on a phone, once the JavaScript runs. */
function PanelFoot({ onClose }: { onClose: () => void }) {
  return (
    <div className="sticky bottom-0 -mx-xl border-t border-rule bg-surface px-xl pt-sm pb-tab-safe min-[900px]:hidden">
      <Button size="lg" onClick={onClose}>
        {DJ_PANEL.done}
      </Button>
    </div>
  )
}

/** "Ajustar o Painel", by the Clima chips (#933): a button, with what the
 * Painel holds off its defaults under it. A link to the panel before the
 * JavaScript; then it opens the panel (a sheet on a phone). */
export function PanelButton({
  panel,
  summary,
  onOpen,
}: {
  /** The panel's id. */
  panel: string
  /** The steps off the default, the tags and the films of the Parecido. */
  summary: readonly string[]
  onOpen?: () => void
}) {
  const text = summary.join(' · ')
  return (
    <div className="flex flex-wrap items-center gap-x-md gap-y-xs">
      <AppLink
        href={`#${panel}`}
        onClick={
          onOpen &&
          ((e) => {
            e.preventDefault()
            onOpen()
          })
        }
        className={formButtonClass({ variant: 'commit', className: 'gap-sm' })}
      >
        <InlineIcon name="tools" className="size-4 shrink-0" />
        {DJ_PANEL.adjust}
      </AppLink>
      <span className="min-w-0 text-meta text-ink-2">
        {text === '' ? DJ_PANEL.allDefault : text}
      </span>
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

type DjPanelProps = {
  /** For the summary line's link (`#id`). */
  id: string
  sliders: readonly PanelSlider[]
  /** The tag picker's popular tags and search (#588); none, no picker
   * (a Casa's Padrões, which keep no tag, #1040). */
  tags?: {
    popular: readonly PopularTag[]
    search: (text: string) => Promise<TagAnswer>
  }
  /** The panel's state (`usePanel`). */
  panel: ReturnType<typeof usePanel>
  /** The JavaScript runs: on a phone, the panel is a sheet. */
  live: boolean
  /** The Grade de sementes, last (#499). */
  seeds?: ReactNode
  /** The heading's level: 3 inside a section of its own (the Padrões). */
  level?: 2 | 3
}

export function DjPanel({
  id,
  sliders,
  tags,
  panel: { steps, setStep: onStep, chips, open, onClose },
  live,
  seeds,
  level = 2,
}: DjPanelProps) {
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
        <PanelHead heading={heading} level={level} stuck={live && open} />
        {sliders.map((slider) => (
          <SliderRow
            key={slider.name}
            slider={slider}
            step={steps[slider.name] ?? slider.defaultStep}
            onStep={onStep}
          />
        ))}
        {tags && (
          <TagPicker
            popular={tags.popular}
            chips={chips}
            search={tags.search}
            live={live}
          />
        )}
        {seeds}
        {live && <PanelFoot onClose={onClose} />}
      </section>
    </>
  )
}
