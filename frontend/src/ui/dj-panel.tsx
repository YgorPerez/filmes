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
import { buttonVariants } from './kit/button-variants'
import { Icon } from './kit/icon'
import type { TagAnswer } from '#/platform/catalog-search'
import { useTagChips, type TagChip } from './tag-chips'
import { SliderRow, type PanelSteps } from './dj-panel-parts'
import { TagPicker } from './tag-picker'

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
export const chipMoods = (
  sliders: readonly PanelSlider[],
  moods: readonly string[],
) => moods.filter((mood) => stepOfMood(sliders, mood) === null)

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
  'max-[899px]:fixed max-[899px]:inset-x-0 max-[899px]:bottom-0 max-[899px]:z-40 max-[899px]:max-h-[85dvh] max-[899px]:overflow-y-auto max-[899px]:overscroll-contain max-[899px]:rounded-b-none max-[899px]:border-t-2 max-[899px]:border-ink max-[899px]:pb-0'
const SHEET_CLOSED = 'max-[899px]:hidden'

/** The panel's title. */
function PanelHead({ heading, level }: { heading: string; level: 2 | 3 }) {
  const Heading = level === 2 ? 'h2' : 'h3'
  return (
    <div className="flex flex-col gap-xs">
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
      <button
        type="button"
        onClick={onClose}
        className={buttonVariants({ variant: 'primary', className: 'w-full' })}
      >
        {DJ_PANEL.done}
      </button>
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
      <a
        href={`#${panel}`}
        onClick={
          onOpen &&
          ((e) => {
            e.preventDefault()
            onOpen()
          })
        }
        className={buttonVariants({ variant: 'commit', className: 'gap-sm' })}
      >
        <Icon name="tools" className="size-4 shrink-0" />
        {DJ_PANEL.adjust}
      </a>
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

export function DjPanel({
  id,
  sliders,
  tags,
  panel: { steps, setStep: onStep, chips, open, onClose },
  live,
  seeds,
  level = 2,
}: {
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
        <PanelHead heading={heading} level={level} />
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
