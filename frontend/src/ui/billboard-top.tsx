import type { Billboard as BillboardModel, BillboardLine } from '@filmes/engine'
import { BILLBOARD } from './billboard.copy'
import { useTitleKind } from './billboard-kind'
import { useEffect, useRef, useState } from 'react'
import { closeOnOutside, HEAD_POPOVERS } from './kit/dismiss'
import { KitIcon as Icon } from './kit/icon'
import { redoneSince } from './billboard-redone'

// The pieces of the Cartaz above the cards (DESIGN.md, Legenda, Força and
// "Saiu da prateleira"), and the Força the cards repeat on each Evidência.

const LEVELS = { strong: 3, moderate: 2, weak: 1 } as const

/** Três pontos de 7px em tinta: the level is how many are filled, never
 * the colour; the `aria-label` says it. */
export function Strength({
  strength,
}: {
  strength: BillboardLine['strength']
}) {
  const filled = LEVELS[strength]
  return (
    <span
      role="img"
      aria-label={BILLBOARD.strengthLabel(BILLBOARD.strength[strength])}
      data-level={filled}
      className="inline-flex gap-0.75"
    >
      {[1, 2, 3].map((dot) => (
        <span
          key={dot}
          className={`size-[7px] rounded-full border border-fg ${
            dot <= filled ? 'bg-ink' : ''
          }`}
        />
      ))}
    </span>
  )
}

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
              <Strength strength={level} />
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
 * version. */
export function Dropped({
  billboard,
  since,
}: {
  billboard: BillboardModel
  since?: number
}) {
  const { left, dropped, arrived } = redoneSince(billboard, since)
  if (left === 0 && arrived === 0) return null
  const line = BILLBOARD.redone(left, arrived)
  if (dropped.length === 0)
    return <p className="text-caption text-fg-2">{line}</p>
  return (
    <details className="text-caption text-fg-2">
      <summary className="flex min-h-touch cursor-pointer list-none flex-wrap items-center gap-x-sm [&::-webkit-details-marker]:hidden">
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

/** Right after Enviar (#934): "Refeito: 2 saíram, 2 novos." in a toast
 * fixed at the top of the window, so the Dono sees the list changed
 * wherever the page lands; it stays until closed. The line on the Cartaz
 * keeps "por quê". Nothing when the version changed nothing. */
export function RedoneToast({
  billboard,
  since,
}: {
  billboard: BillboardModel
  since?: number
}) {
  const [closed, setClosed] = useState(false)
  const { left, arrived } = redoneSince(billboard, since)
  const shown = !closed && (left > 0 || arrived > 0)
  // The focus comes here once (#1091): after Enviar it fell to the page,
  // and a screen reader never heard what changed.
  const toast = useRef<HTMLDivElement>(null)
  useEffect(() => {
    // Once, on the page that came back: never again on a later render.
    toast.current?.focus({ preventScroll: true })
  }, [])
  if (!shown) return null
  return (
    <div
      ref={toast}
      role="status"
      tabIndex={-1}
      className="fixed inset-x-0 top-[calc(env(safe-area-inset-top)+12px)] z-30 mx-auto flex w-fit max-w-[calc(100vw-32px)] items-center gap-sm rounded-md border-2 border-fg bg-raised py-2xs pr-2xs pl-lg text-control-m text-fg"
    >
      <span>{BILLBOARD.redone(left, arrived)}</span>
      <button
        type="button"
        aria-label={BILLBOARD.redoneClose}
        onClick={() => setClosed(true)}
        className="grid size-touch shrink-0 cursor-pointer place-items-center rounded-full"
      >
        <Icon name="close" className="size-5" />
      </button>
    </div>
  )
}
