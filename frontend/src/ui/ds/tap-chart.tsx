import {
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import {
  monthDays,
  isEmptyBar,
  STATS_PAGE,
  turnedMonth,
  WEEK,
  type StatsBar,
  type StatsView,
} from '@filmes/finder/stats-page'
import { Button } from './button'
import { cx } from './cx'
import { personFill } from './person-fill'
import { Icon } from './icons'
import { formatNumber } from './nota'
import { ChartTable } from './stat-tile'

// The charts of the Estatísticas that open their parts (#3193, spec #3166, D26): a bar, or a day of a month, is a
// button, and what is behind the chosen one shows under the chart. The chosen one is velvet, and says so without the
// colour too: its number over it and its name in bold. The whole column is the target, not the painted bar. One stop
// of the Tab key, the arrows inside, and the values as a table for a screen reader. Of several Pessoas (#3196) each has
// her own bar in her colour, side by side, and the names with the chosen values stand under the chart.

type ChartProps = {
  view: StatsView
  /** The chart's name, with what the view shows. */
  name: string
  chosen: string
  onChoose: (key: string) => void
}

/** The arrows go to the next button that can be chosen, past the empty. */
function moveFocus(event: KeyboardEvent<HTMLElement>, down: number) {
  const steps: Readonly<Record<string, number>> = {
    ArrowLeft: -1,
    ArrowRight: 1,
    ArrowUp: -down,
    ArrowDown: down,
  }
  const step = steps[event.key]
  if (step === undefined || step === 0) return
  event.preventDefault()
  const all = [...event.currentTarget.querySelectorAll('button')]
  let at = all.indexOf(event.target as HTMLButtonElement) + step
  while (all[at]?.disabled) at += Math.sign(step)
  all[at]?.focus()
  all[at]?.click()
}

const RING =
  'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-ink'

export function TapChart(props: ChartProps) {
  const { view, name } = props
  return (
    <figure data-chart className="m-0 flex min-w-0 flex-col gap-1.5">
      {view.id === 'days' ? <Days {...props} /> : <Bars {...props} />}
      <ChartTable caption={name} head={view.head} rows={view.rows} />
    </figure>
  )
}

/** A bar's least width, in px: the twelve months fit a phone, and years
 * and decades past its width scroll. */
const SLOT = 44
const LEAST = 26
const WIDE: ReadonlySet<StatsView['id']> = new Set<StatsView['id']>([
  'years',
  'decades',
  'rated-decades',
  'sessions',
])

function Bars({ view, name, chosen, onChoose }: ChartProps) {
  const { bars } = view
  const max = view.max ?? Math.max(1, ...bars.map((bar) => bar.value))
  const slot = WIDE.has(view.id) ? SLOT : LEAST
  const row = useRef<HTMLDivElement>(null)
  // More years than the width holds open where the chosen one is.
  useLayoutEffect(() => {
    const scroller = row.current
    const bar = scroller?.querySelector<HTMLElement>('[aria-pressed=true]')
    if (scroller && bar)
      scroller.scrollLeft = bar.offsetLeft - scroller.clientWidth / 2
  }, [])
  return (
    <div
      ref={row}
      role="group"
      aria-label={name}
      data-bars
      className="scrollbar-pointer relative grid overflow-x-auto font-ui"
      style={{
        gridTemplateColumns: `repeat(${bars.length}, minmax(${slot}px, 1fr))`,
      }}
      onKeyDown={(event) => moveFocus(event, 0)}
    >
      {bars.map((bar, index) => (
        <Bar
          key={bar.key}
          bar={bar}
          max={max}
          people={view.people}
          index={index}
          on={bar.key === chosen}
          onChoose={onChoose}
        />
      ))}
    </div>
  )
}

function Bar({
  bar,
  max,
  people,
  index,
  on,
  onChoose,
}: {
  bar: StatsBar
  /** What a bar as tall as the chart is worth. */
  max: number
  people: StatsView['people']
  index: number
  on: boolean
  onChoose: ChartProps['onChoose']
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={bar.caption}
      disabled={isEmptyBar(bar)}
      tabIndex={on ? 0 : -1}
      onClick={() => onChoose(bar.key)}
      className={cx(
        'group flex min-w-0 cursor-pointer flex-col items-center rounded-xs disabled:cursor-default',
        RING,
      )}
    >
      {people ? (
        <Beside bar={bar} max={max} people={people} index={index} on={on} />
      ) : (
        <Alone bar={bar} max={max} index={index} on={on} />
      )}
      <span
        className={cx(
          'pt-1.5 text-caption',
          on ? 'font-bold text-fg' : 'text-fg-2',
        )}
      >
        {bar.label}
      </span>
    </button>
  )
}

type Drawn = { bar: StatsBar; max: number; index: number; on: boolean }

const PLOT = 'flex h-36 w-full justify-center border-b border-line-strong'

/** One bar, its number over it while chosen. */
function Alone({ bar, max, index, on }: Drawn) {
  return (
    <span className={cx(PLOT, 'flex-col items-center justify-end')}>
      <span
        className={cx(
          'text-caption tabular-nums',
          on
            ? 'font-bold text-fg'
            : 'text-fg-2 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100',
        )}
      >
        {bar.value > 0 && formatNumber(bar.value)}
      </span>
      <span
        className={cx(
          'tap-bar block w-[78%] max-w-14 rounded-t-xs transition-colors duration-(--duration-state)',
          on ? 'bg-brand-ink' : 'bg-line-strong group-hover:bg-fg-2',
        )}
        style={{
          height: `calc((100% - 1.25rem) * ${bar.value / max})`,
          minHeight: bar.value > 0 ? 3 : 0,
          animationDelay: `${index * 15}ms`,
        }}
      />
    </span>
  )
}

/** A bar for each Pessoa, in her colour; the chosen place is lit. */
function Beside({
  bar,
  max,
  people,
  index,
  on,
}: Drawn & { people: NonNullable<StatsView['people']> }) {
  return (
    <span
      className={cx(
        PLOT,
        'items-end gap-0.5 rounded-t-sm px-1 pt-2',
        on ? 'bg-brand-tint' : 'group-hover:bg-sunken',
      )}
    >
      {people.map(({ key, color }, i) => {
        const value = bar.parts?.[i]?.value ?? null
        return (
          <span
            key={key}
            className={cx(
              'tap-bar block min-w-0 max-w-5 flex-1 rounded-t-xs',
              personFill(color),
            )}
            style={{
              height: `${(100 * (value ?? 0)) / max}%`,
              minHeight: value === null ? 0 : 3,
              animationDelay: `${index * 15}ms`,
            }}
          />
        )
      })}
    </span>
  )
}

const MOST_DOTS = 3

/** How many titles, as dots under the day; from three on, three. */
function Dots({ count }: { count: number }) {
  return (
    <span className="flex h-1.5 gap-0.5">
      {Array.from({ length: Math.min(count, MOST_DOTS) }, (_, i) => (
        <span key={i} className="size-1.5 rounded-full bg-brand-ink" />
      ))}
    </span>
  )
}

/** The days of a year, a month at a time: what she saw as dots under the
 * day, and the arrows of the head change the month. */
function Days({ view, name, chosen, onChoose }: ChartProps) {
  const bars = new Map(view.bars.map((bar) => [bar.key, bar]))
  const [month, setMonth] = useState(() => chosen.slice(4, 11))
  const { days, before, name: monthName } = monthDays(month)
  const open = days.filter((key) => bars.has(key))
  const stop = open.includes(chosen) ? chosen : open[0]
  return (
    <div className="flex w-full max-w-md flex-col gap-1 font-ui">
      <MonthHead month={month} name={monthName} onTurn={setMonth} />
      <div
        aria-hidden="true"
        className="grid grid-cols-7 text-center text-caption text-fg-2"
      >
        {WEEK.map((day, i) => (
          <span key={i}>{day}</span>
        ))}
      </div>
      <div
        role="group"
        aria-label={`${name}, ${monthName}`}
        className="grid grid-cols-7"
        onKeyDown={(event) => moveFocus(event, 7)}
      >
        {days.map((key, i) => (
          <Day
            key={key}
            number={i + 1}
            bar={bars.get(key)}
            column={i === 0 ? before + 1 : undefined}
            on={key === chosen}
            stop={key === stop}
            onChoose={onChoose}
          />
        ))}
      </div>
    </div>
  )
}

function MonthHead({
  month,
  name,
  onTurn,
}: {
  /** `YYYY-MM`. */
  month: string
  name: string
  onTurn: (month: string) => void
}) {
  const before = turnedMonth(month, -1)
  const after = turnedMonth(month, 1)
  return (
    <div className="flex items-center justify-between">
      <Turn
        label={STATS_PAGE.previousMonth}
        disabled={before === null}
        onClick={() => before !== null && onTurn(before)}
      >
        <Icon name="chevronRight" size={20} className="rotate-180" />
      </Turn>
      <p aria-live="polite" className="text-title-s text-fg capitalize">
        {name}
      </p>
      <Turn
        label={STATS_PAGE.nextMonth}
        disabled={after === null}
        onClick={() => after !== null && onTurn(after)}
      >
        <Icon name="chevronRight" size={20} />
      </Turn>
    </div>
  )
}

/** A day; one with nothing seen has no `bar` and cannot be chosen. */
function Day({
  number,
  bar,
  column,
  on,
  stop,
  onChoose,
}: {
  number: number
  bar: StatsBar | undefined
  /** Where the first of the month starts in the week. */
  column: number | undefined
  on: boolean
  /** The one the Tab key stops at. */
  stop: boolean
  onChoose: ChartProps['onChoose']
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={bar?.caption}
      disabled={bar === undefined}
      tabIndex={stop ? 0 : -1}
      onClick={() => bar && onChoose(bar.key)}
      style={{ gridColumnStart: column }}
      className={cx(
        'flex min-h-11 min-w-0 cursor-pointer flex-col items-center justify-center gap-1 rounded-sm border-(length:--border-width-stroke) border-transparent text-control-s tabular-nums disabled:cursor-default',
        bar === undefined ? 'text-fg-2' : 'font-bold text-fg',
        on && 'border-brand bg-brand-tint',
        bar !== undefined && !on && 'hover:bg-sunken',
        RING,
      )}
    >
      {number}
      <Dots count={bar?.value ?? 0} />
    </button>
  )
}

function Turn({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string
  disabled: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <Button
      variant="quiet"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="min-w-11"
    >
      {children}
    </Button>
  )
}
