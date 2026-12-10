import type { Billboard as BillboardModel } from '@filmes/engine'
import { BILLBOARD } from './billboard.copy'
import { chosenPanel, panelWords, type Marks } from './billboard-marks'
import { DjSummary, SliderRow } from './dj-panel-parts'
import { DJ_PANEL } from './dj-panel.copy'
import { KitIcon as Icon } from './kit/icon'

// The Painel on the Cartaz (#495, map #455): the sliders of the engine's
// `panelSliders()` in a fold of the reply box, beside the Clima chips, and
// a summary line on top while a step is off its default, which opens the
// fold. A slider moved goes in the reply's text as the `painel:` line;
// Enviar redoes the open Session with it, and another Painel replaces the
// whole list. A closed Session shows neither.

/** The fold's id: the summary line links to it. */
export const PANEL_ID = 'painel'

/** The fold with the sliders, at the version's steps until the Dono moves
 * one. */
export function BillboardPanel({
  billboard,
  marks,
  open,
  onOpen,
  onPanel,
}: {
  billboard: BillboardModel
  marks: Marks
  open: boolean
  onOpen: (open: boolean) => void
  onPanel: (panel: Record<string, number>) => void
}) {
  const steps = chosenPanel(billboard, marks)
  return (
    <details
      id={PANEL_ID}
      open={open}
      onToggle={(e) => onOpen(e.currentTarget.open)}
      className="scroll-mt-2xl border-t border-line"
    >
      <summary className="flex min-h-touch cursor-pointer list-none items-center justify-between gap-sm text-control-s select-none [&::-webkit-details-marker]:hidden">
        {BILLBOARD.reply.panelOpen}
        <Icon
          name="chevron"
          className="size-[18px] text-fg-2 transition-[rotate] [details[open]>summary>&]:rotate-180 motion-reduce:transition-none"
        />
      </summary>
      <div className="flex flex-col gap-xl pb-xs">
        <p className="text-caption text-fg-2">
          {DJ_PANEL.lead} {BILLBOARD.reply.panelHint}.
        </p>
        {billboard.panelSliders.map((slider) => (
          <SliderRow
            key={slider.name}
            slider={slider}
            step={steps[slider.name] ?? slider.defaultStep}
            form={false}
            onStep={(name, step) => onPanel({ ...steps, [name]: step })}
          />
        ))}
      </div>
    </details>
  )
}

/** The line on top of the Cartaz, only while a slider is off its default:
 * the steps ("Desconhecido · Até 1999"), opening the fold. */
export function BillboardPanelSummary({
  billboard,
  marks,
  onOpen,
}: {
  billboard: BillboardModel
  marks: Marks
  onOpen: () => void
}) {
  const steps = chosenPanel(billboard, marks)
  if (panelWords(billboard, steps).length === 0) return null
  return (
    <DjSummary
      panel={PANEL_ID}
      sliders={billboard.panelSliders}
      steps={steps}
      moods={[]}
      onOpen={onOpen}
    />
  )
}
