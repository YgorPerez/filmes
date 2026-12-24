import { useLayoutEffect, useRef, useState } from 'react'
import type { FacetValue } from '@filmes/finder/filter-facets'
import { FILTER_LAYOUT_WORDS, arrangeLine } from '@filmes/finder/filter-layout'
import { OPEN_VALUES } from '@filmes/finder/filter-navigation'
import { TriChip } from './chip'
import { cx } from './cx'

// A line of Filtros' first screen (#3176, D23 of #3166): the chips of one filter, on one line that scrolls sideways on
// the phone and on two at most from 900px. What is on as Filtros opens is in view, first when it would not be; from
// then on no chip changes place, so the order is worked out once, from the width of each chip.

/** What a chip grows by when it goes on: the icon, its gap and the bold. */
const GROWTH = 30
/** The most lines where the chips wrap. */
const MAX_LINES = 2

type Measured = {
  readonly widths: ReadonlyMap<string, number>
  readonly room: number
  readonly gap: number
  readonly lines: number
}

/** How many of `values`, in that order, the measured line shows. */
function fitting(values: readonly string[], measured: Measured) {
  const { widths, room, gap, lines } = measured
  let line = 1
  let used = 0
  for (const [i, value] of values.entries()) {
    const width = widths.get(value) ?? 0
    if (used > 0 && used + width > room) {
      line++
      used = 0
      if (line > lines) return i
    }
    used += width + gap
  }
  return values.length
}

/** The line's width, and its chips' as wide as each one gets. */
function measure(line: HTMLElement): Measured {
  const style = getComputedStyle(line)
  const pixels = (value: string) => Number.parseFloat(value) || 0
  return {
    widths: new Map(
      [...line.querySelectorAll<HTMLElement>('[data-value]')].map((chip) => [
        chip.dataset.value ?? '',
        chip.offsetWidth +
          (chip.querySelector('[data-state=none]') ? GROWTH : 0),
      ]),
    ),
    room:
      line.clientWidth - pixels(style.paddingLeft) - pixels(style.paddingRight),
    gap: pixels(style.columnGap),
    lines: style.flexWrap === 'wrap' ? MAX_LINES : 1,
  }
}

/** The line's values in their order, and whether it hides any. */
function useLine(values: readonly FacetValue[], opened: ReadonlySet<string>) {
  const ref = useRef<HTMLDivElement>(null)
  const [measured, setMeasured] = useState<Measured>()
  useLayoutEffect(() => {
    const line = ref.current
    if (!line) return
    const first = measure(line)
    setMeasured(first)
    if (typeof ResizeObserver === 'undefined') return
    // A narrower or wider window: the chips keep the widths of the opening.
    const resize = new ResizeObserver(() => {
      const { widths: _, ...now } = measure(line)
      setMeasured({ ...first, ...now })
    })
    resize.observe(line)
    return () => resize.disconnect()
  }, [])
  const known = values.map(({ value }) => value)
  const isOn = (value: string) => opened.has(value)
  // Before it is measured, every value it may show.
  if (!measured)
    return {
      ref,
      shown: values.filter((v, i) => i < OPEN_VALUES || isOn(v.value)),
      hides: false,
    }
  const candidates = known.filter((value) => measured.widths.has(value))
  const { values: order, fit } = arrangeLine(candidates, isOn, (each) =>
    fitting(each, measured),
  )
  const drawn = measured.lines === 1 ? order : order.slice(0, fit)
  return {
    ref,
    shown: drawn.flatMap(
      (value) => values.find((v) => v.value === value) ?? [],
    ),
    hides: fit < values.length,
  }
}

export function FilterLine({
  title,
  values,
  opened,
  note,
  onTap,
  onAll,
}: {
  title: string
  values: readonly FacetValue[]
  /** The values on as Filtros opened. */
  opened: ReadonlySet<string>
  /** What is on and is not on the line, said beside the title. */
  note?: (inView: (value: string) => boolean) => string | undefined
  onTap: (value: string) => void
  /** Opens the filter's page; none, the line has it all. `always`, the page
   * has more than the values. */
  onAll?: { open: () => void; always: boolean }
}) {
  const { ref, shown, hides } = useLine(values, opened)
  const out = note?.((value) => shown.some((each) => each.value === value))
  return (
    <>
      <LineHead
        title={title}
        note={out}
        onAll={onAll && (hides || onAll.always) ? onAll.open : undefined}
      />
      <div
        ref={ref}
        className={cx(
          '-mx-gutter -my-1 flex gap-2 overflow-x-auto px-gutter py-1 [scrollbar-width:none]',
          'min-[900px]:flex-wrap min-[900px]:overflow-visible',
        )}
      >
        {shown.map(({ value, label, state }) => (
          <span key={value} data-value={value} className="flex shrink-0">
            <TriChip label={label} state={state} onCycle={() => onTap(value)} />
          </span>
        ))}
      </div>
    </>
  )
}

/** A line's title, what is on out of its sight, and Ver todos. */
export function LineHead({
  title,
  note,
  onAll,
}: {
  title: string
  note?: string
  onAll?: () => void
}) {
  return (
    <div className="-my-1.5 flex min-h-11 items-center gap-3">
      <h3 className="shrink-0 text-title-s">{title}</h3>
      {note && (
        <span className="min-w-0 truncate text-caption text-brand-ink">
          {note}
        </span>
      )}
      {onAll && (
        <button
          type="button"
          aria-label={FILTER_LAYOUT_WORDS.showAllOf(title)}
          onClick={onAll}
          className="ml-auto min-h-11 shrink-0 cursor-pointer text-control-s font-normal text-fg-2 hover:text-fg focus-visible:outline-2 focus-visible:outline-brand-ink"
        >
          {FILTER_LAYOUT_WORDS.showAll} <span aria-hidden="true">›</span>
        </button>
      )}
    </div>
  )
}
