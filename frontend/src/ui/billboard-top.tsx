import type { Billboard as BillboardModel } from '@filmes/engine'
import { BILLBOARD } from './billboard.copy'
import { useTitleKind } from './billboard-kind'
import { useEffect, useRef } from 'react'
import { closeOnOutside, HEAD_POPOVERS } from './kit/dismiss'
import { Toast, ToastRegion } from './ds/toast'
import { redoneSince } from './billboard-redone'
import { StrengthMark } from './ds/evidence-line'

// The pieces of the Cartaz above the cards (DESIGN.md, Legenda, Força and
// "Saiu da prateleira"). The Força's dots are the app's one mark,
// `StrengthMark` of `ds/evidence-line.tsx` (#1216).

/** "pesa contra", the mark of an Evidência against the film (#272): a
 * label in its outline, beside the text it qualifies. */
export function AgainstMark() {
  return (
    <span className="inline-block rounded-full border border-line px-1.5 align-[1px] text-control-s whitespace-nowrap text-fg-2 uppercase">
      {BILLBOARD.against}
    </span>
  )
}

/** Where the key opens from its "?": `end` (the default) grows to the
 * left, for a "?" at the right of its row; `start` grows to the right,
 * for the one beside the Session's date (#966). On a phone it spans the
 * window less its 16px gutters, under the "?", wherever the "?" sits: it
 * never falls off the screen. */
const LEGEND_ALIGN = {
  end: 'sm:right-0',
  start: 'sm:left-0',
} as const

/** The three Forças in words, behind a "?" (#272): the Presentes are in
 * the page's head, and the key is for who asks. A tap outside or Esc
 * closes it, and so does opening the ⋯ menu (`kit/dismiss.ts`). */
export function Legend({
  align = 'end',
}: {
  align?: keyof typeof LEGEND_ALIGN
}) {
  const kind = useTitleKind()
  return (
    <details
      ref={closeOnOutside}
      name={HEAD_POPOVERS}
      className="group/legend relative self-end"
    >
      <summary
        aria-label={BILLBOARD.legend}
        className="grid size-touch cursor-pointer list-none place-items-center rounded-full border border-line bg-raised text-control-m text-fg [&::-webkit-details-marker]:hidden"
      >
        ?
      </summary>
      <div
        className={`fixed inset-x-2xl z-20 mt-xs flex flex-col gap-sm rounded-md border border-line bg-raised p-lg text-caption text-fg-2 sm:absolute sm:inset-x-auto sm:top-full sm:w-max sm:max-w-[320px] ${LEGEND_ALIGN[align]}`}
      >
        <p>{BILLBOARD.legendLead}</p>
        <ul className="flex flex-col gap-xs">
          {(['strong', 'moderate', 'weak'] as const).map((level) => (
            <li key={level} className="inline-flex items-center gap-sm">
              <StrengthMark strength={level} />
              {BILLBOARD.strength[level]}
            </li>
          ))}
        </ul>
        <p>
          <AgainstMark /> {BILLBOARD.againstLegend(kind)}
        </p>
        <p>{BILLBOARD.coverageLegend(kind, true)}</p>
      </div>
    </details>
  )
}

/** What changed since the version she replied to (`since`, #1092), in
 * one line ("Refeito: 2 saíram, 2 novos."), with why each film left
 * behind "por quê", the title in the clerk's hand. Nothing on a first
 * version. `why`: the toast's "por quê" brought her here (#1217), so the
 * fold comes open, in view, with the focus on it. `focus`: the toast
 * closed with the focus in it (#1286), so the focus comes to the line,
 * where the toast's words still are, never lost to the page. */
export function Dropped({
  billboard,
  since,
  why = false,
  focus = false,
}: {
  billboard: BillboardModel
  since?: number
  why?: boolean
  focus?: boolean
}) {
  const { left, dropped, arrived } = redoneSince(billboard, since)
  const fold = useRef<HTMLElement | null>(null)
  useEffect(() => {
    if (why) fold.current?.scrollIntoView({ block: 'center' })
    if (why || focus) fold.current?.focus({ preventScroll: true })
  }, [why, focus])
  if (left === 0 && arrived === 0) return null
  const line = BILLBOARD.redone(left, arrived)
  if (dropped.length === 0)
    return (
      <p
        ref={(p) => {
          fold.current = p
        }}
        tabIndex={-1}
        className="text-caption text-fg-2 outline-none"
      >
        {line}
      </p>
    )
  return (
    <details open={why || undefined} className="text-caption text-fg-2">
      <summary
        ref={fold}
        className="flex min-h-touch cursor-pointer list-none flex-wrap items-center gap-x-sm [&::-webkit-details-marker]:hidden"
      >
        <span>{line}</span>
        <span className="font-semibold text-fg underline underline-offset-2">
          {BILLBOARD.redoneWhy}
        </span>
      </summary>
      <ul className="flex flex-col gap-2xs pb-xs">
        {dropped.map((d) => (
          <li key={d.id}>
            {BILLBOARD.dropped}{' '}
            <span className="text-body-m text-fg">{d.title}</span> ({d.reason})
          </li>
        ))}
      </ul>
    </details>
  )
}

/** How long the Refeito stays on its own (#1286), as the Filtros' toast. */
const REDONE_MS = 6000

/** Right after Enviar (#934): "Refeito: 2 saíram, 2 novos." in the house
 * toast (`ds/toast.tsx`), above the tabs or the Cartaz's own bar, so the
 * Dono sees the list changed wherever the page lands; it closes by itself
 * after a few seconds, held while the pointer or the focus is on it
 * (#1286). While it shows, the line on the Cartaz does not (#1217): its
 * "por quê" closes the toast and opens that line's fold. The focus comes
 * to it once, so a screen reader hears it (#1091). */
export function RedoneToast({
  billboard,
  since,
  onClose,
  onWhy,
}: {
  billboard: BillboardModel
  since?: number
  /** `focused`: the focus was in the toast as it closed (#1286). */
  onClose: (focused: boolean) => void
  onWhy: () => void
}) {
  const { left, dropped, arrived } = redoneSince(billboard, since)
  if (left === 0 && arrived === 0) return null
  return (
    <ToastRegion focusOnMount>
      <Toast
        message={BILLBOARD.redone(left, arrived)}
        action={dropped.length > 0 ? BILLBOARD.redoneWhy : undefined}
        onAction={onWhy}
        onClose={() => onClose(focusInToast())}
        closeAfter={REDONE_MS}
      />
    </ToastRegion>
  )
}

/** Whether the focus is in a toast's region, the region itself included. */
export const focusInToast = () =>
  document.activeElement?.closest('.ds-toast-region') != null
