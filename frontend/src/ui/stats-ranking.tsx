import { useState } from 'react'
import type { StatsItem, StatsRanking } from '@filmes/engine'
import { BarList } from './kit/bar-list'
import { Segmented } from './ds/segmented'
import { Slip } from './kit/slip'
import { oneDecimal, STATS } from './stats.copy'

// One ranking of the Estatísticas (#620): genres, countries, a part of the
// crew... as bars, the most watched by films or, with the toggle, the
// highest rated by her mean Nota: the DS segmented control, one look for a
// choice of one of two on the page (#1239).

type View = 'watched' | 'rated'

const VIEWS: readonly View[] = ['watched', 'rated']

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
  const [view, setView] = useState<View>('watched')
  const items = view === 'watched' ? ranking.mostWatched : ranking.highestRated
  return (
    <Slip id={id} title={title}>
      <div className="max-w-xs">
        <Segmented
          label={title}
          options={VIEWS.map((option) => ({
            value: option,
            label: STATS.toggle[option],
          }))}
          value={view}
          onChange={setView}
        />
      </div>
      {items.length === 0 ? (
        <p className="text-ink-2">{STATS.fewRated}</p>
      ) : (
        <BarList
          caption={
            view === 'watched'
              ? STATS.watchedCaption(title, unit)
              : STATS.ratedCaption(title)
          }
          items={bars(items, view)}
        />
      )}
    </Slip>
  )
}
