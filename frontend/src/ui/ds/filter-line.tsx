import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { FacetValue } from '@filmes/finder/filter-facets'
import { FILTER_LAYOUT_WORDS, arrangeLine } from '@filmes/finder/filter-layout'
import { OPEN_VALUES } from '@filmes/finder/filter-navigation'
import { TriChip } from './chip'
import { cx } from './cx'
import { Icon } from './icons'

// A line of Filtros' first screen (#3176, D23 of #3166): the chips of one filter, on one line that scrolls sideways on
// the phone and on two at most from 900px. What is on as Filtros opens is in view, first when it would not be; from
// then on no chip changes place, so the order is worked out once, from the width of each chip.

/** One line of chips: it scrolls sideways on the phone, to the screen's
 * edges, and wraps from 900px. */
export const CHIP_LINE = cx(
  '-mx-gutter -my-1 flex gap-2 overflow-x-auto px-gutter py-1 [scrollbar-width:none] *:shrink-0',
  'min-[900px]:mx-0 min-[900px]:flex-wrap min-[900px]:overflow-visible min-[900px]:px-0',
)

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
  level,
}: {
  title: string
  /** The title's heading. */
  level?: 2 | 3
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
        level={level}
        note={out}
        onAll={onAll && (hides || onAll.always) ? onAll.open : undefined}
      />
      <div ref={ref} className={CHIP_LINE}>
        {shown.map(({ value, label, state }) => (
          <span key={value} data-value={value} className="flex">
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
  all,
  level = 3,
}: {
  title: string
  note?: string
  onAll?: () => void
  /** What the way to its page says, when not Ver todos. */
  all?: string
  level?: 2 | 3
}) {
  const Title = `h${level}` as const
  return (
    <div className="-my-1.5 flex min-h-11 items-center gap-3">
      <Title className="shrink-0 text-title-s">{title}</Title>
      {note && (
        <span className="min-w-0 truncate text-caption text-brand-ink">
          {note}
        </span>
      )}
      {onAll && (
        <button
          type="button"
          aria-label={
            all ? `${all}, ${title}` : FILTER_LAYOUT_WORDS.showAllOf(title)
          }
          onClick={onAll}
          className="ml-auto min-h-11 shrink-0 cursor-pointer text-control-s font-normal text-fg-2 hover:text-fg focus-visible:outline-2 focus-visible:outline-brand-ink"
        >
          {all ?? FILTER_LAYOUT_WORDS.showAll} <span aria-hidden="true">›</span>
        </button>
      )}
    </div>
  )
}

/** A row that opens a page of its own: its title, and what is on in it. */
export function PageRow({
  title,
  onOpen,
  children,
}: {
  title: string
  onOpen: () => void
  children?: ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex min-h-12 w-full cursor-pointer items-center gap-3 py-2 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-ink"
    >
      <span className="shrink-0 text-control-m">{title}</span>
      <span className="ml-auto flex min-w-0 items-center gap-2">
        {children}
        <Icon name="chevronRight" size={20} className="shrink-0 text-fg-2" />
      </span>
    </button>
  )
}
