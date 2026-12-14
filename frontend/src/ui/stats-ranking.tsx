import { AppLink } from '#/ui/app-link'
import { galleryHref, type GallerySearch } from '#/content/gallery-search'
import { titlePath } from '#/content/paths'
import { createContext, useContext, useState, type ReactNode } from 'react'
import type { StatsFilm, StatsItem, StatsRanking } from '@filmes/engine'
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
// values all tie draws no bars (#1362). The crew's lists (Diretores,
// Elenco, Roteiro...) share one card, a switch over them, so they do not
// stack nine screens of cards of the same weight (#1455).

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

type Title = Pick<StatsFilm, 'filmId' | 'title' | 'year'> & {
  readonly seen?: boolean
}

/** The titles behind a row, and the whole selection in Explorar. */
export function StatsTitles({
  titles,
  search,
}: {
  titles: readonly Title[]
  /** The Galeria the titles come from; null shows no link to it. */
  search: GallerySearch | null
}) {
  return (
    <div className="flex flex-col gap-xs">
      {titles.map((film, index) => (
        <div key={film.filmId} className="flex flex-col">
          {film.seen !== undefined && film.seen !== titles[index - 1]?.seen && (
            <span className="text-meta-strong text-ink-2">
              {film.seen ? STATS.seen : STATS.missing}
            </span>
          )}
          <AppLink
            className="wrap-anywhere py-1 text-body text-ink underline"
            href={titlePath(film.filmId, 'film')}
          >
            {film.title ?? STATS.outsideCatalog}
            {film.year === null ? '' : ` (${film.year})`}
          </AppLink>
        </div>
      ))}
      {search !== null && (
        <AppLink
          className="self-start py-2 text-control-s text-brand-ink"
          href={galleryHref(search)}
        >
          {STATS.gallery}
        </AppLink>
      )}
    </div>
  )
}

const rankingSearch = (id: string, key: string): GallerySearch => {
  switch (id) {
    case 'genres':
      return { genero: key }
    case 'countries':
      return { pais: key }
    case 'languages':
      return { idioma: key }
    case 'themes-tags':
      return { tag: key }
    case 'themes-moods':
      return { clima: key }
    case 'crew-composers':
      return { compositor: key }
    case 'crew-studios':
      return { estudio: key }
    case 'series-generos':
      return { tipo: 'serie', genero: key }
    case 'series-criadores':
      return { tipo: 'serie', com: key }
    default:
      return { com: key }
  }
}

const bars = (id: string, items: readonly StatsItem[], view: View) =>
  items.map((item) => ({
    label: item.label,
    expanded: (
      <StatsTitles titles={item.titles} search={rankingSearch(id, item.key)} />
    ),
    value: view === 'watched' ? item.films : oneDecimal(item.mean ?? 0),
  }))

/** One ranking: its bars, the first `PREVIEW` and "Ver todos" for the
 * rest, in the page's view. */
function RankingBars({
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
    id,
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
  if (items.length === 0) return <p className="text-ink-2">{STATS.fewRated}</p>
  return (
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
  )
}

export function RankingSlip({
  id,
  title,
  ranking,
  unit,
}: {
  id: string
  title: string
  ranking: StatsRanking
  /** What the counts count: "filmes", or "séries" (#629). */
  unit?: string
}) {
  return (
    <Panel id={id} title={title}>
      <RankingBars id={id} title={title} ranking={ranking} unit={unit} />
    </Panel>
  )
}

/** A ranking of the page, by the part of `personStats` it reads. */
export interface ShownRanking {
  readonly id: string
  readonly title: string
  readonly ranking: StatsRanking
}

/** The crew's lists in one card (#1455): a switch over Diretores,
 * Elenco, Roteiro... and the chosen one's bars. The switch scrolls
 * sideways on a phone rather than squeeze seven names. */
export function CrewSlip({ parts }: { parts: readonly ShownRanking[] }) {
  const [chosen, setChosen] = useState(parts[0]?.id ?? '')
  const part = parts.find((one) => one.id === chosen) ?? parts[0]
  if (part === undefined) return null
  return (
    <Panel id="elenco-e-equipe" title={STATS.crewTitle}>
      <div className="flex flex-col gap-md">
        <div className="scrollbar-pointer -mx-1 overflow-x-auto px-1">
          <div className="w-max min-w-full">
            <Segmented
              label={STATS.crewLabel}
              options={parts.map((one) => ({
                value: one.id,
                label: one.title,
              }))}
              value={part.id}
              onChange={setChosen}
            />
          </div>
        </div>
        <RankingBars
          id={part.id}
          key={part.id}
          title={part.title}
          ranking={part.ranking}
        />
      </div>
    </Panel>
  )
}
