import { useId, useState, type ReactNode } from 'react'
import {
  entryRow,
  longestBar,
  PROGRESS_KINDS,
  progressRing,
  STATS_LISTS,
  STATS_ORDERS,
  type StatsOrder,
  type StatsRing,
  type StatsTab,
} from '@filmes/finder/stats-lists'
import { STATS_PAGE, type StatsPage } from '@filmes/finder/stats-page'
import { ShadcnSkeleton } from './shadcn/skeleton'
import { Button } from './ds/button'
import { buttonClass } from './ds/button-class'
import { cx } from './ds/cx'
import { Icon } from './ds/icons'
import { ProgressRing } from './ds/progress-ring'
import { Segmented } from './ds/segmented'
import { TapChart } from './ds/tap-chart'
import { useKeptChoice } from './kept-choice'
import { AllEntries, Behind, WaitingBehind } from './stats-behind'
import { EntryRow, RingWords } from './stats-rows'
import { useEntries, type StatsSource } from './stats-titles'

// The lists of the Estatísticas (#3194, spec #3166, D26): who appears most, with a photo, and what does, one switch
// over both between the most seen and the highest Nota; and her progress, a grid of rings. The same gesture as the
// charts': the first is open, a tap shows the posters of another right there, and "Ver todos" has the whole list.

/** How many rows a list shows before "Ver todos". */
const ROWS = 5

function SectionHead({
  id,
  title,
  all,
  onAll,
}: {
  id: string
  title: string
  /** What "Ver todos" opens, for a screen reader; null for nothing. */
  all: string | null
  onAll: () => void
}) {
  return (
    <div className="flex min-h-11 items-center justify-between gap-3">
      <h2 id={id} className="text-title-m text-fg">
        {title}
      </h2>
      {all !== null && (
        <Button
          variant="quiet"
          aria-haspopup="dialog"
          aria-label={STATS_PAGE.allOf(all)}
          onClick={onAll}
          className="-mr-2 shrink-0"
        >
          {STATS_PAGE.all}
        </Button>
      )}
    </div>
  )
}

/** Which list is shown, in chips that scroll sideways on a phone. */
function Chips<V extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: ReadonlyArray<{ readonly id: V; readonly label: string }>
  value: V
  onChange: (value: V) => void
}) {
  if (options.length < 2) return null
  return (
    <div
      role="group"
      aria-label={label}
      className="scrollbar-pointer -mx-gutter -my-1 flex gap-2 overflow-x-auto px-gutter py-1 min-[900px]:mx-0 min-[900px]:flex-wrap min-[900px]:px-0"
    >
      {options.map((option) => {
        const on = option.id === value
        return (
          <button
            key={option.id}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(option.id)}
            className={buttonClass({
              size: 'seat',
              selected: on,
              className: 'shrink-0',
            })}
          >
            {on && <Icon name="check" size={16} />}
            {option.label}
          </button>
        )
      })}
    </div>
  )
}

function Failed({ onRetry }: { onRetry: () => void }) {
  return (
    <p className="flex flex-wrap items-center gap-x-3 text-body-m text-fg-2">
      {STATS_LISTS.pages.failed}
      <Button variant="quiet" onClick={onRetry}>
        {STATS_LISTS.pages.retry}
      </Button>
    </p>
  )
}

/** Who and what appears most, under the one switch of their order. */
export function Rankings({
  page,
  source,
}: {
  page: StatsPage
  source: StatsSource
}) {
  const [order, setOrder] = useKeptChoice<StatsOrder>('order', 'watched')
  if (page.who.length + page.what.length === 0) return null
  return (
    <div className="flex min-w-0 flex-col gap-group">
      <div className="max-w-md">
        <Segmented
          label={STATS_LISTS.order}
          options={STATS_ORDERS.map((one) => ({
            value: one.order,
            label: one.label,
          }))}
          value={order}
          onChange={setOrder}
        />
      </div>
      <div className="grid min-w-0 grid-cols-1 items-start gap-section min-[900px]:grid-cols-2">
        <Ranking
          id="quem"
          title={STATS_LISTS.who}
          tabs={page.who}
          order={order}
          source={source}
        />
        <Ranking
          id="o-que"
          title={STATS_LISTS.what}
          tabs={page.what}
          order={order}
          source={source}
          decades={page.decades}
        />
      </div>
    </div>
  )
}

function Ranking({
  id,
  title,
  tabs,
  order,
  source,
  decades = null,
}: {
  id: string
  title: string
  tabs: ReadonlyArray<StatsTab>
  order: StatsOrder
  source: StatsSource
  decades?: StatsPage['decades']
}) {
  const titleId = useId()
  const [chosen, choose] = useKeptChoice<StatsTab['id'] | null>(id, null)
  const [all, setAll] = useState(false)
  const tab = tabs.find((one) => one.id === chosen) ?? tabs[0]
  if (tab === undefined) return null
  return (
    <section
      id={id}
      aria-labelledby={titleId}
      className="flex min-w-0 scroll-mt-4 flex-col gap-3"
    >
      <SectionHead
        id={titleId}
        title={title}
        all={tab.id === 'decades' ? null : tab.label}
        onAll={() => setAll(true)}
      />
      <Chips
        label={STATS_LISTS.which}
        options={tabs}
        value={tab.id}
        onChange={choose}
      />
      {tab.id === 'decades' && decades !== null ? (
        <Decades key={order} decades={decades} order={order} source={source} />
      ) : (
        <List
          key={`${tab.id} ${order}`}
          tab={tab}
          order={order}
          source={source}
          all={all}
          onClose={() => setAll(false)}
        />
      )}
    </section>
  )
}

type ListProps = { tab: StatsTab; order: StatsOrder; source: StatsSource }

/** The first of a list, and the whole of it under "Ver todos". */
function List({
  all,
  onClose,
  ...list
}: ListProps & { all: boolean; onClose: () => void }) {
  return (
    <>
      <Rows {...list} />
      <AllEntries
        source={list.source}
        of={list.tab.id}
        order={list.order}
        title={list.tab.label}
        open={all}
        onClose={onClose}
      />
    </>
  )
}

/** The first of a list, the first of them open. */
function Rows({ tab, order, source }: ListProps) {
  const { query, entries } = useEntries(source, tab.id, order)
  /** Null while she chose none; empty once she closed what was open. */
  const [picked, pick] = useKeptChoice<string | null>(
    `${tab.id} ${order}`,
    null,
  )
  if (query.isPending) return <WaitingRows />
  if (query.isError && entries.length === 0)
    return <Failed onRetry={() => void query.refetch()} />
  if (entries.length === 0)
    return <p className="text-body-m text-fg-2">{STATS_LISTS.fewRated}</p>
  const open = picked ?? entries[0]?.key
  const top = longestBar(entries, order)
  return (
    <ul aria-label={tab.label} className="flex flex-col">
      {entries.slice(0, ROWS).map((entry) => (
        <li key={entry.key} className="border-b border-line">
          <EntryRow
            of={tab.id}
            entry={entry}
            scope={source.scope}
            order={order}
            top={top}
            open={entry.key === open}
            onOpen={() => pick(entry.key === open ? '' : entry.key)}
          />
          {entry.key === open && (
            <div className="pb-3">
              <Behind
                source={source}
                of={entry.key}
                caption={entryRow(entry, source.scope).caption}
                shown={STATS_LISTS.best}
                detail={null}
              />
            </div>
          )}
        </li>
      ))}
    </ul>
  )
}

/** A list on the way, as tall as it comes: the first of it is open. */
function WaitingRows() {
  return (
    <div aria-busy="true" className="flex flex-col">
      {Array.from({ length: ROWS }, (_, n) => (
        <div key={n} className="border-b border-line">
          <div className="flex h-15 items-center">
            <ShadcnSkeleton className="h-11 w-full" />
          </div>
          {n === 0 && (
            <div className="pb-3">
              <WaitingBehind />
            </div>
          )}
        </div>
      ))}
    </div>
  )
}

/** The rings on the way, and the posters behind the first. */
function WaitingRings() {
  return (
    <div aria-busy="true" className="flex flex-col gap-3">
      <div className={RING_GRID}>
        {Array.from({ length: RINGS }, (_, n) => (
          <ShadcnSkeleton key={n} className="h-20 w-full" />
        ))}
      </div>
      <TwoSides>
        <WaitingBehind />
        <WaitingBehind />
      </TwoSides>
    </div>
  )
}

function Decades({
  decades,
  order,
  source,
}: {
  decades: NonNullable<StatsPage['decades']>
  order: StatsOrder
  source: StatsSource
}) {
  const view = decades[order]
  const [picked, pick] = useKeptChoice<string | null>(`decades ${order}`, null)
  if (view === null)
    return <p className="text-body-m text-fg-2">{STATS_LISTS.fewRated}</p>
  const chosen = picked ?? view.chosen
  const bar = view.bars.find(({ key }) => key === chosen)
  return (
    <div className="flex min-w-0 flex-col gap-group">
      <TapChart
        view={view}
        name={STATS_LISTS.decades}
        chosen={chosen}
        onChoose={pick}
      />
      {bar && (
        <Behind
          source={source}
          of={bar.key}
          caption={bar.caption}
          detail={bar.detail}
        />
      )}
    </div>
  )
}

/** The films she saw again and her Séries with the most episodes. */
export function Most({
  most,
  source,
}: {
  most: StatsPage['most']
  source: StatsSource
}) {
  const titleId = useId()
  if (most.length === 0) return null
  return (
    <section
      id="mais-vistos"
      aria-labelledby={titleId}
      className="flex min-w-0 scroll-mt-4 flex-col gap-group"
    >
      <h2 id={titleId} className="text-title-m text-fg">
        {STATS_LISTS.most}
      </h2>
      {most.map(({ key, caption, detail }) => (
        <Behind
          key={key}
          source={source}
          of={key}
          caption={caption}
          detail={detail}
        />
      ))}
    </section>
  )
}

/** How many rings stand on the page before "Ver todos". */
const RINGS = 8
const RING_GRID = 'grid grid-cols-2 gap-2 min-[700px]:grid-cols-4'

/** Her progress: a ring for each list, the closest to done first. */
export function Progress({ source }: { source: StatsSource }) {
  const titleId = useId()
  const every = useEntries(source, 'progress', 'watched')
  const [kind, setKind] = useKeptChoice<
    (typeof PROGRESS_KINDS)[number]['kind']
  >('progress', 'progress')
  const [all, setAll] = useState(false)
  const { isSuccess } = every.query
  if (isSuccess && every.kinds.length === 0) return null
  const kinds = PROGRESS_KINDS.filter(
    (one) =>
      (one.kind === 'progress' && every.kinds.length > 1) ||
      every.kinds.some((has) => has === one.kind),
  )
  const label =
    kind === 'progress'
      ? STATS_LISTS.progress
      : (kinds.find((one) => one.kind === kind)?.label ?? STATS_LISTS.progress)
  return (
    <section
      id="progresso"
      aria-labelledby={titleId}
      className="flex min-w-0 scroll-mt-4 flex-col gap-3"
    >
      <SectionHead
        id={titleId}
        title={STATS_LISTS.progress}
        all={isSuccess ? label : null}
        onAll={() => setAll(true)}
      />
      <Chips
        label={STATS_LISTS.progressKinds}
        options={kinds.map((one) => ({ id: one.kind, label: one.label }))}
        value={kind}
        onChange={setKind}
      />
      <Rings key={kind} of={kind} label={label} source={source} />
      <AllEntries
        key={`all ${kind}`}
        source={source}
        of={kind}
        order="watched"
        title={label}
        open={all}
        onClose={() => setAll(false)}
      />
    </section>
  )
}

function Rings({
  of,
  label,
  source,
}: {
  of: string
  label: string
  source: StatsSource
}) {
  const { query, entries } = useEntries(source, of, 'watched')
  const [picked, pick] = useKeptChoice<string | null>(`ring ${of}`, null)
  if (query.isPending) return <WaitingRings />
  if (query.isError && entries.length === 0)
    return <Failed onRetry={() => void query.refetch()} />
  // The ones with nothing seen wait at the end of "Ver todos".
  const begun = entries.filter((entry) => entry.titles > 0)
  const rings = (begun.length > 0 ? begun : entries)
    .slice(0, RINGS)
    .map((entry) => progressRing(entry, source.scope))
  const chosen = rings.find((ring) => ring.key === picked) ?? rings[0]
  return (
    <>
      <ul
        aria-label={label}
        className={RING_GRID}
      >
        {rings.map((ring) => (
          <li key={ring.key} className="flex min-w-0">
            <RingTile
              ring={ring}
              on={ring === chosen}
              onChoose={() => pick(ring.key)}
            />
          </li>
        ))}
      </ul>
      {chosen && (
        <TwoSides>
          {chosen.sides.map((side) => (
            <Behind
              key={side.key}
              source={source}
              of={side.key}
              caption={side.caption}
              detail={null}
            />
          ))}
        </TwoSides>
      )}
    </>
  )
}

function TwoSides({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-w-0 grid-cols-1 gap-3 min-[900px]:grid-flow-col min-[900px]:auto-cols-fr min-[900px]:grid-cols-none min-[900px]:gap-section">
      {children}
    </div>
  )
}

function RingTile({
  ring,
  on,
  onChoose,
}: {
  ring: StatsRing
  on: boolean
  onChoose: () => void
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={ring.caption}
      onClick={onChoose}
      className={cx(
        'flex min-h-20 w-full min-w-0 cursor-pointer items-center gap-2.5 rounded-md border-(length:--border-width-stroke) p-2.5 text-left font-ui text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink',
        on
          ? 'border-brand bg-brand-tint font-bold'
          : 'border-line bg-raised hover:border-line-strong',
      )}
    >
      <ProgressRing share={ring.share}>{ring.count}</ProgressRing>
      <RingWords ring={ring} />
    </button>
  )
}
