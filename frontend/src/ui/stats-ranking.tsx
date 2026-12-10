import { createContext, useContext, useState, type ReactNode } from 'react'
import type { StatsItem, StatsRanking } from '@filmes/engine'
import { BarList } from './kit/bar-list'
import { ties } from './kit/bar-ties'
import { Icon } from './ds/icons'
import { Segmented } from './ds/segmented'
import { Panel } from './ds/panel'
import { oneDecimal, STATS } from './stats.copy'

// One ranking of the Estatísticas (#620): genres, countries, a part of the
// crew... as bars, the most watched by films or the highest rated by her
// mean Nota. One switch for the whole page picks which (#1289), the DS
// segmented control held on top while she scrolls through the lists; each
// list shows its first five and "Ver todos" for the rest. A list whose
// values all tie draws no bars (#1362).

type View = 'watched' | 'rated'

const VIEWS: readonly View[] = ['watched', 'rated']

/** How many rows a list shows before "Ver todos" (#1289). */
export const PREVIEW = 5

const ViewContext = createContext<{
  view: View
  setView: (view: View) => void
}>({ view: 'watched', setView: () => undefined })

/** Holds the page's one "Mais vistos / Maior nota" for every ranking in
 * it. */
export function RankingViewProvider({ children }: { children: ReactNode }) {
  const [view, setView] = useState<View>('watched')
  return (
    <ViewContext.Provider value={{ view, setView }}>
      {children}
    </ViewContext.Provider>
  )
}

/** The page's one switch, above the first ranking, kept in sight while
 * she scrolls past the lists. */
export function RankingViewSwitch() {
  const { view, setView } = useContext(ViewContext)
  return (
    <div className="sticky top-0 z-[5] -mx-4 bg-canvas px-4 py-2 min-[900px]:top-16">
      <div className="max-w-xs">
        <Segmented
          label={STATS.toggleLabel}
          options={VIEWS.map((option) => ({
            value: option,
            label: STATS.toggle[option],
          }))}
          value={view}
          onChange={setView}
        />
      </div>
    </div>
  )
}

/** The rest of a list past its first `PREVIEW`, folded under "Ver todos
 * os N", the native disclosure with the drawn chevron. */
export function ShowAll({
  count,
  label = STATS.showAll(count),
  children,
}: {
  /** The whole list's length. */
  count: number
  /** The words of the fold, when not "Ver todos os N". */
  label?: string
  children: ReactNode
}) {
  return (
    <details className="group/all flex flex-col">
      <summary className="flex min-h-11 w-fit cursor-pointer list-none items-center gap-1 text-control-s text-brand-ink [&::-webkit-details-marker]:hidden">
        {label}
        <Icon
          name="chevronDown"
          size={18}
          className="shrink-0 group-open/all:rotate-180"
        />
      </summary>
      <div className="pt-md">{children}</div>
    </details>
  )
}

const bars = (items: readonly StatsItem[], view: View) =>
  items.map((item) => ({
    label: item.label,
    value: view === 'watched' ? item.films : oneDecimal(item.mean ?? 0),
  }))

export function RankingSlip({
  id,
  title,
  ranking,
  unit = 'filmes',
}: {
  id: string
  title: string
  ranking: StatsRanking
  /** What the counts count: "filmes", or "séries" (#629). */
  unit?: string
}) {
  const { view } = useContext(ViewContext)
  const items = bars(
    view === 'watched' ? ranking.mostWatched : ranking.highestRated,
    view,
  )
  const caption =
    view === 'watched'
      ? STATS.watchedCaption(title, unit)
      : STATS.ratedCaption(title)
  const max = Math.max(0, ...items.map((item) => item.value))
  const flat = ties(items)
  const rest = items.slice(PREVIEW)
  return (
    <Panel id={id} title={title}>
      {items.length === 0 ? (
        <p className="text-ink-2">{STATS.fewRated}</p>
      ) : (
        <div className="flex flex-col gap-sm">
          <BarList
            caption={caption}
            items={items.slice(0, PREVIEW)}
            max={max}
            flat={flat}
          />
          {rest.length > 0 && (
            <ShowAll count={items.length}>
              <BarList
                caption={STATS.restCaption(caption)}
                items={rest}
                max={max}
                flat={flat}
                start={PREVIEW + 1}
              />
            </ShowAll>
          )}
        </div>
      )}
    </Panel>
  )
}
