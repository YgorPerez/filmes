import type {
  ReportLevel,
  StatsShows,
  StatsRanking,
  StatsFilm,
  StatsItem,
  StatsCalendar,
  CompareSide,
  CompareStats,
  CompatibilityFilm,
  CrowdFilm,
  StatsCrowd,
  PersonStats,
  PublicStats,
  ReviewChoice,
  ReviewViewing,
  YearInReview,
  YearStory,
  GroupChosenFilm,
  GroupStats,
  GroupReviewChoice,
  GroupYearInReview,
} from '@filmes/engine'
import { Fragment } from 'react'
import {
  capitalized,
  YOU,
  PUBLIC_STATS,
  percent,
  membersOf,
  nameIn,
  type Member,
} from './household-settings'
import { ShareButton } from './share-button'
import { Button, AppLink } from './ds/button'
import { galleryHref, type GallerySearch } from '#/content/gallery-search'
import {
  titlePath,
  personPath,
  statsPath,
  yearInReviewPath,
  type StatsKind,
  importsPath,
  filmPath,
  publicStatsPath,
  publicYearInReviewPath,
  publicYearInReviewImagePath,
  householdYearInReviewPath,
  groupYearInReviewPath,
  groupStatsPath,
  sessionPath,
} from '#/content/paths'
import {
  createContext,
  useContext,
  useState,
  type ReactNode,
  type ComponentProps,
  useSyncExternalStore,
} from 'react'
import {
  BarList,
  Bar,
  CalendarHeat,
  HistogramPair,
  Histogram,
  LineChart,
} from './ds/bar-list'
import { ties } from './ds/nota'
import { Stars } from './ds/stars'
import { Icon } from './ds/icons'
import { Segmented } from './ds/segmented'
import { SegmentedLinks } from './ds/segmented-links'
import { Halves } from './ds/halves'
import { Screen } from './ds/page-head'
import { Panel } from './ds/panel'
import { Columns, type ColumnItem, StatTile } from './ds/stat-tile'
import { personColors } from '@filmes/engine/person-colors'
import { Avatar } from './ds/avatar'
import { Meta } from './meta-line'
import { FoldRow } from './ds/fold-row'
import { CHOSEN_CURRENT, formButtonClass, buttonClass } from './ds/button-class'
import type {
  StatsPage,
  PublicYearInReviewPage,
  YearInReviewPage,
  YearInReviewSoon,
  GroupStatsPage,
  GroupYearInReviewPage,
  GroupYearInReviewSoon,
} from '#/platform/stats'
import { useBack } from './came-from'
import { YOU_BACK, shortDate } from './dates'
import {
  COMPARE,
  count as statsCount,
  monthName,
  STATS,
} from '@filmes/finder/stats-words'
import {
  hasShows,
  YEAR_IN_REVIEW,
  YEAR_IN_REVIEW_CARD,
} from './year-in-review-words'
import { FilmCover } from './ds/film-cover'
import { Alert, Alert as GroupStatsAlert } from './ds/notice'
import { NewSessionLink } from './session-frame'
import { householdPath } from '#/content/session-request'

/** A language as the Wikidata labels it ("língua hindi", "língua
 * inglesa"), as one says it (#1044): "hindi", "inglês". */
const languageName = (label: string) => {
  const match = /^língua (.+)$/i.exec(label)
  if (!match?.[1]) return label
  return match[1]
    .replace(/esa$/, 'ês')
    .replace(/ã$/, 'ão')
    .replace(/ola$/, 'ol')
    .replace(/(n|c|g|ss|r|i)a$/, '$1o')
}

/** A ranking worth a list: one where some item has more than one film.
 * Every count at 1 says nothing about her (#1289). */
const telling = (ranking: StatsRanking) =>
  ranking.mostWatched.some((item) => item.films > 1)

// One ranking of the Estatísticas (#620): genres, countries, a part of the crew... as bars, the most watched by films
// or the highest rated by her mean Nota. One switch for the whole page picks which (#1289), the DS segmented control
// held on top while she scrolls through the lists; each list shows its first five and "Ver todos" for the rest. A
// list whose values all tie draws no bars (#1362). The crew's lists (Diretores, Elenco, Roteiro...) share one card, a
// switch over them, so they do not stack nine screens of cards of the same weight (#1455).

type View = 'watched' | 'rated'

const VIEWS: readonly View[] = ['watched', 'rated']

/** How many rows a list shows before "Ver todos" (#1289). */
const PREVIEW = 5

const ViewContext = createContext<{
  view: View
  setView: (view: View) => void
}>({ view: 'watched', setView: () => undefined })

/** Holds the page's one "Mais vistos / Maior nota" for every ranking in
 * it. */
function RankingViewProvider({ children }: { children: ReactNode }) {
  const [view, setView] = useState<View>('watched')
  return (
    <ViewContext.Provider value={{ view, setView }}>
      {children}
    </ViewContext.Provider>
  )
}

/** The page's one switch, above the first ranking, kept in sight while
 * she scrolls past the lists. */
function RankingViewSwitch() {
  const { view, setView } = useContext(ViewContext)
  return (
    <div className="sticky top-0 z-[5] -mx-4 bg-canvas px-4 py-2 min-[900px]:top-16">
      <div className="max-w-80">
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
function ShowAll({
  count,
  label,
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
        {label ?? STATS.showAll(count)}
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
function StatsTitles({
  titles,
  search,
}: {
  titles: readonly Title[]
  /** The Galeria the titles come from; null shows no link to it. */
  search: GallerySearch | null
}) {
  return (
    <div className="flex flex-col">
      {titles.map((film, index) => (
        <div key={film.filmId} className="flex flex-col">
          {film.seen !== undefined && film.seen !== titles[index - 1]?.seen && (
            <span className="text-meta-strong text-ink-2">
              {film.seen ? STATS.seen : STATS.missing}
            </span>
          )}
          <AppLink
            className="flex min-h-11 items-center text-body text-ink underline"
            href={titlePath(film.filmId, 'film')}
          >
            <span className="min-w-0 wrap-anywhere">
              {film.title ?? STATS.outsideCatalog}
              {film.year === null ? '' : ` (${film.year})`}
            </span>
          </AppLink>
        </div>
      ))}
      {search !== null && (
        <AppLink
          className="inline-flex min-h-11 items-center self-start text-control-s text-brand-ink"
          href={galleryHref(search)}
        >
          {STATS.gallery}
        </AppLink>
      )}
    </div>
  )
}

const rankingFields = new Map<string, keyof GallerySearch>([
  ['genres', 'genero'],
  ['countries', 'pais'],
  ['languages', 'idioma'],
  ['themes-tags', 'tag'],
  ['themes-moods', 'clima'],
  ['crew-composers', 'compositor'],
  ['crew-studios', 'estudio'],
])

const rankingSearch = (id: string, key: string): GallerySearch => {
  if (id === 'series-generos') return { tipo: 'serie', genero: key }
  if (id === 'series-criadores') return { tipo: 'serie', com: key }
  return { [rankingFields.get(id) ?? 'com']: key }
}

const bars = (id: string, items: readonly StatsItem[], view: View) =>
  items.map((item) => ({
    label: item.label,
    expanded: (
      <StatsTitles titles={item.titles} search={rankingSearch(id, item.key)} />
    ),
    // A mean as it shows, to a tenth of a star, so the ones that read alike tie.
    value:
      view === 'watched' ? item.films : Math.round((item.mean ?? 0) * 5) / 5,
  }))

/** A mean Nota beside its bar: "★ 4,2". */
const meanNota = (rating: number) => <Stars rating={rating} mean />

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
  const format = view === 'watched' ? undefined : meanNota
  const rest = items.slice(PREVIEW)
  if (items.length === 0) return <p className="text-ink-2">{STATS.fewRated}</p>
  return (
    <div className="flex flex-col gap-sm">
      <BarList
        caption={caption}
        items={items.slice(0, PREVIEW)}
        max={max}
        flat={flat}
        format={format}
      />
      {rest.length > 0 && (
        <ShowAll count={items.length}>
          <BarList
            caption={STATS.restCaption(caption)}
            items={rest}
            max={max}
            flat={flat}
            start={PREVIEW + 1}
            format={format}
          />
        </ShowAll>
      )}
    </div>
  )
}

function RankingSlip({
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
interface ShownRanking {
  readonly id: string
  readonly title: string
  readonly ranking: StatsRanking
}

/** The crew's lists in one card (#1455): a switch over Diretores,
 * Elenco, Roteiro... and the chosen one's bars. The switch scrolls
 * sideways on a phone rather than squeeze seven names. */
function CrewSlip({ parts }: { parts: readonly ShownRanking[] }) {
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

// The calendar of the Estatísticas (#621): the longest streak of weeks, the days with 2 or more films, Reprises
// against first viewings and, in a year, the films released in it; then the films per day (a year's heat), per month
// (per year of all time) and per weekday. No chart per week: 52 numbered columns said less than the day heat above
// them (#1428). Without an Assistida with a date, there is nothing to draw. Each bar above 0 is a link to the films
// behind it (#1724): a `#part` of the page, whose block the CSS `:target` shows under the charts, so it works without
// JavaScript; "Fechar" goes back to the calendar.

/** A bar with the films it opens. */
interface StatsCalendarBar extends ColumnItem {
  /** The `#part` of its films. */
  readonly id: string
  readonly name: string
  readonly titles: readonly StatsFilm[]
}

const bar = (
  label: string,
  value: number,
  key: string,
  when: string,
  titles: readonly StatsFilm[] | undefined,
): StatsCalendarBar => {
  const id = `calendario-${key}`
  return {
    label,
    value,
    id,
    href: `#${id}`,
    name: STATS.calendar.bar(value, when),
    titles: titles ?? [],
  }
}

/** All time, the months summed per year. */
const yearsOf = (calendar: StatsCalendar): readonly StatsCalendarBar[] => {
  const counts = new Map<string, number>()
  for (const { month, viewings } of calendar.months)
    counts.set(
      month.slice(0, 4),
      (counts.get(month.slice(0, 4)) ?? 0) + viewings,
    )
  return [...counts].map(([year, value]) =>
    bar(
      year,
      value,
      year,
      STATS.calendar.inYearBar(year),
      calendar.titles.years[year],
    ),
  )
}

const monthsOf = (calendar: StatsCalendar): readonly StatsCalendarBar[] =>
  calendar.months.map((m) =>
    bar(
      monthName(m.month),
      m.viewings,
      m.month,
      STATS.calendar.inMonthBar(m.month),
      calendar.titles.months[m.month],
    ),
  )

const weekdaysOf = (calendar: StatsCalendar): readonly StatsCalendarBar[] =>
  calendar.weekdays.map((value, i) =>
    bar(
      STATS.calendar.weekdayNames[i] ?? String(i),
      value,
      `dia-${i + 1}`,
      STATS.calendar.onWeekday[i] ?? '',
      calendar.titles.weekdays[i],
    ),
  )

/** The films of each bar above 0, hidden until its link targets them. */
function BarFilms({ bars }: { bars: readonly StatsCalendarBar[] }) {
  return (
    <>
      {bars
        .filter((b) => b.value > 0)
        .map((b) => (
          <section
            key={b.id}
            id={b.id}
            aria-label={b.name}
            className="hidden scroll-mt-lg flex-col gap-xs rounded-plate bg-surface-2 p-sm target:flex"
          >
            <p className="text-meta-strong text-ink">{b.name}</p>
            <StatsTitles titles={b.titles} search={null} />
            <AppLink
              className="inline-flex min-h-11 items-center self-start text-control-s text-brand-ink"
              href="#calendario"
            >
              {STATS.calendar.closeBar}
            </AppLink>
          </section>
        ))}
    </>
  )
}

function CalendarSlip({
  calendar,
  year,
}: {
  calendar: StatsCalendar
  /** The year shown; null is all time. */
  year: number | null
}) {
  const copy = STATS.calendar
  const { streak, repeats } = calendar
  if (streak === null) return null
  return (
    <Panel id="calendario" title={copy.title}>
      <CalendarTiles calendar={calendar} year={year} />
      <p className="text-meta text-ink-2">
        {copy.streakSpan(streak.start, streak.end)}
      </p>
      {year === null && (
        <p className="text-meta text-ink-2">
          {copy.undated(repeats.first + repeats.repeats)}
        </p>
      )}
      <CalendarCharts calendar={calendar} year={year} />
      <Columns
        caption={copy.weekdays}
        head={copy.weekdaysHead}
        items={weekdaysOf(calendar)}
      />
      <BarFilms bars={weekdaysOf(calendar)} />
    </Panel>
  )
}

type CalendarProps = {
  calendar: StatsCalendar
  year: number | null
}

/** The streak, the busy days, first times and repeats and, in a year,
 * the films released in it. */
function CalendarTiles({ calendar, year }: CalendarProps) {
  const copy = STATS.calendar
  const { streak, repeats, released } = calendar
  if (streak === null) return null
  return (
    <div className="grid grid-cols-2 gap-sm sm:grid-cols-4">
      <StatTile value={streak.weeks} label={copy.streak(streak.weeks)} />
      <StatTile
        value={calendar.busyDays}
        label={copy.busyDays(calendar.busyDays)}
      />
      <StatTile value={repeats.first} label={copy.first(repeats.first)} />
      <StatTile value={repeats.repeats} label={copy.repeats(repeats.repeats)} />
      {year !== null && released !== null && (
        <>
          <StatTile
            value={released.inYear}
            label={copy.inYear(year, released.inYear)}
          />
          <StatTile
            value={released.earlier}
            label={copy.earlier(released.earlier)}
          />
        </>
      )}
    </div>
  )
}

/** All time: the years; a year: its heatmap and its months. */
function CalendarCharts({ calendar, year }: CalendarProps) {
  const copy = STATS.calendar
  return year === null ? (
    <>
      <Columns
        caption={copy.years}
        head={copy.yearsHead}
        items={yearsOf(calendar)}
      />
      <BarFilms bars={yearsOf(calendar)} />
    </>
  ) : (
    <>
      <CalendarHeat
        caption={copy.heat(year)}
        year={year}
        days={calendar.days.map((d) => ({
          date: d.date,
          count: d.viewings,
        }))}
      />
      <Columns
        caption={copy.months}
        head={copy.monthsHead}
        items={monthsOf(calendar)}
      />
      <BarFilms bars={monthsOf(calendar)} />
    </>
  )
}

// The taste comparison of two Pessoas (#622, map #586), at `/pessoas/<a>/comparar/<b>`, from a row of her
// Compatibilidade: the tiles of both, their Notas side by side, the films both rated high and the ones they disagree
// on most, and each one's genres, decades and directors in two columns, each in her colour with her initial. Each
// list shows its first five and "Ver todos" for the rest (#1289).

/** One of the two as the page shows her: her colour and initial, and her
 * name, "você" for the Dono who looks (#1233). */
interface Shown {
  readonly side: CompareSide
  readonly color: number
  readonly initial: string
  readonly name: string
}

const shownOf = (
  sides: readonly [CompareSide, CompareSide],
  viewer: string | undefined,
): [Shown, Shown] => {
  // Her colour by her slug (#1224): the same whichever side opened the
  // page, so A with B and B with A paint each one alike.
  const colors = personColors(sides.map((s) => s.person))
  const one = (side: CompareSide): Shown => ({
    side,
    color: colors.get(side.person) ?? 1,
    initial: side.name.charAt(0).toUpperCase(),
    name: side.person === viewer ? YOU : side.name,
  })
  return [one(sides[0]), one(sides[1])]
}

/** Her colour, initial and name at the start of a label: "Você". */
const label = (shown: Shown) => ({ ...shown, name: capitalized(shown.name) })

export function CompareScreen({
  slug,
  own,
  page,
  viewer,
}: {
  /** The first Pessoa, the page the link came from. */
  slug: string
  /** Her page is Meu gosto: the Dono looking from her own. */
  own: boolean
  /** Null when the engine cannot run here. */
  page: CompareStats | null
  /** The slug of the Dono who looks: "Você" in the title (#1096). */
  viewer?: string
}) {
  const [a, b] = page?.people ?? []
  const name = a?.name ?? slug
  const side =
    viewer === undefined
      ? null
      : a?.person === viewer
        ? 'a'
        : b?.person === viewer
          ? 'b'
          : null
  return (
    <Screen
      title={
        a === undefined || b === undefined
          ? COMPARE.back(name)
          : COMPARE.title(a.name, b.name, side)
      }
      lead={
        a === undefined || b === undefined
          ? undefined
          : COMPARE.lead(a.name, b.name, side)
      }
      back={{ href: personPath(slug, own), label: COMPARE.back(name, own) }}
    >
      {page === null || a === undefined || b === undefined ? (
        <Alert>{COMPARE.unavailable}</Alert>
      ) : (
        <CompareBody page={page} sides={shownOf([a, b], viewer)} />
      )}
    </Screen>
  )
}

/** The two side by side, once the engine gave both. */
function CompareBody({
  page,
  sides: [a, b],
}: {
  page: CompareStats
  sides: [Shown, Shown]
}) {
  return (
    <>
      <Tiles page={page} />
      <Halves
        left={
          <>
            <Sides sides={[a, b]} />
            <Ratings sides={[a, b]} />
            <Films
              id="adorados-em-comum"
              copy={COMPARE.bothLoved}
              films={page.bothLoved}
              names={[a.name, b.name]}
              none={COMPARE.bothLoved.none}
            />
            <Films
              id="discordam"
              copy={COMPARE.disagreements}
              films={page.disagreements}
              names={[a.name, b.name]}
              none={COMPARE.disagreements.none(page.minShared)}
            />
          </>
        }
        right={
          <>
            {' '}
            {COMPARE.sections.map((section) => {
              const rows = rowsOf([a.side, b.side], section.part)
              return standsOut(rows) ? (
                <Paired
                  key={section.id}
                  id={section.id}
                  title={section.title}
                  sides={[a, b]}
                  rows={rows}
                />
              ) : null
            })}
          </>
        }
      />
    </>
  )
}

/** The agreement tile only once it has a number (#1428): a "–" said
 * nothing that "Onde mais discordam" does not say. */
function Tiles({ page }: { page: CompareStats }) {
  const { tiles } = COMPARE
  return (
    <div className="grid grid-cols-2 gap-sm sm:grid-cols-3">
      {page.agreement !== null && (
        <StatTile
          value={COMPARE.percent(page.agreement)}
          label={tiles.agreement}
        />
      )}
      <StatTile value={page.bothSeen} label={tiles.bothSeen(page.bothSeen)} />
      <StatTile value={page.shared} label={tiles.shared(page.shared)} />
    </div>
  )
}

/** Each one's films and mean, in two columns. */
function Sides({ sides }: { sides: readonly [Shown, Shown] }) {
  return (
    <Panel id="cada-pessoa" title={COMPARE.eachOne}>
      <div className="grid grid-cols-2 gap-sm">
        {sides.map((shown) => (
          <div key={shown.side.person} className="flex min-w-0 flex-col gap-sm">
            <Who shown={shown} />
            <StatTile
              value={shown.side.films}
              label={COMPARE.tiles.films(shown.side.films)}
            />
            {shown.side.ratings.mean !== null && (
              <StatTile
                value={<Stars rating={shown.side.ratings.mean} mean />}
                label={COMPARE.tiles.mean}
              />
            )}
          </div>
        ))}
      </div>
    </Panel>
  )
}

/** Her initial in her colour and her name. */
function Who({ shown }: { shown: Shown }) {
  return (
    <h3 className="flex min-w-0 items-center gap-xs text-body font-semibold text-ink">
      <Avatar person={shown} />
      <span className="truncate">{capitalized(shown.name)}</span>
    </h3>
  )
}

function Ratings({ sides }: { sides: readonly [Shown, Shown] }) {
  const copy = COMPARE.ratings
  const rated = sides.some((shown) => shown.side.ratings.count > 0)
  return (
    <Panel id="notas" title={copy.title} lead={rated ? copy.lead : copy.none}>
      {rated && (
        <HistogramPair
          caption={copy.caption(sides[0].name, sides[1].name)}
          series={[
            {
              person: label(sides[0]),
              counts: sides[0].side.ratings.buckets.map((b) => b.count),
            },
            {
              person: label(sides[1]),
              counts: sides[1].side.ratings.buckets.map((b) => b.count),
            },
          ]}
        />
      )}
    </Panel>
  )
}

function Films({
  id,
  copy,
  films,
  names: [mine, theirs],
  none,
}: {
  id: string
  copy: { readonly title: string; readonly lead: string }
  films: readonly CompatibilityFilm[]
  names: readonly [string, string]
  none: string
}) {
  // An empty list is one line, not a card that says only that (#1455).
  if (films.length === 0)
    return (
      <p id={id} className="text-meta text-ink-2">
        {COMPARE.emptyLine(copy.title, none)}
      </p>
    )
  return (
    <Panel
      id={id}
      title={copy.title}
      aside={String(films.length)}
      lead={copy.lead}
    >
      <div className="flex flex-col gap-sm">
        <FilmList films={films.slice(0, PREVIEW)} names={[mine, theirs]} />
        {films.length > PREVIEW && (
          <ShowAll count={films.length}>
            <FilmList films={films.slice(PREVIEW)} names={[mine, theirs]} />
          </ShowAll>
        )}
      </div>
    </Panel>
  )
}

/** Whose Nota it is, then the stars: "Você ★ 4,5". */
function NotaOf({ name, rating }: { name: string; rating: number }) {
  return (
    <span className="whitespace-nowrap">
      {capitalized(name)} <Stars rating={rating} />
    </span>
  )
}

function FilmList({
  films,
  names: [mine, theirs],
}: {
  films: readonly CompatibilityFilm[]
  names: readonly [string, string]
}) {
  return (
    <ul className="flex flex-col gap-2xs">
      {films.map((film) => (
        <li key={film.filmId} className="flex flex-wrap gap-x-sm">
          <span>{COMPARE.film(film.title, film.year)}</span>
          <Meta
            parts={[
              <NotaOf key="mine" name={mine} rating={film.mine} />,
              <NotaOf key="theirs" name={theirs} rating={film.theirs} />,
            ]}
          />
        </li>
      ))}
    </ul>
  )
}

type Part = (typeof COMPARE.sections)[number]['part']

/** A row of a paired section: the label and each one's share of her
 * films, 0 to 1; null for a genre or director outside her most watched,
 * whose count the page does not have. */
interface PairRow {
  readonly label: string
  readonly shares: readonly [number | null, number | null]
}

/** The most rows a ranking shows, its biggest shares first. */
const MOST_ROWS = 10

/** A decade under this share of both one's films is left out (#1362): a
 * row of 0–1% says nothing. */
const MIN_DECADE_SHARE = 0.02

/** Her films' share that `films` is, 0 to 1. */
const shareOf = (side: CompareSide, films: number) =>
  side.films > 0 ? films / side.films : 0

const decadeShare = (side: CompareSide, decade: number) =>
  shareOf(side, side.decades.find((d) => d.decade === decade)?.films ?? 0)

/** Null for a label outside her most watched. */
const rankedShare = (
  side: CompareSide,
  part: Exclude<Part, 'decades'>,
  text: string,
) => {
  const found = side[part].mostWatched.find((m) => m.label === text)
  return found === undefined ? null : shareOf(side, found.films)
}

/** Both sides' rows of a section, on the same scale (#1233): the share of
 * each one's films, so a Pessoa with fifty times the films does not drown
 * the other. Decades oldest first, without those under 2% of both;
 * genres and directors by the bigger share of the two, then the sum of
 * both, then the name (#1362). */
const rowsOf = (
  sides: readonly [CompareSide, CompareSide],
  part: Part,
): readonly PairRow[] => {
  if (part === 'decades') {
    const decades = [
      ...new Set(sides.flatMap((s) => s.decades.map((d) => d.decade))),
    ].sort((x, y) => x - y)
    return decades
      .map((decade): PairRow => ({
        label: String(decade),
        shares: [decadeShare(sides[0], decade), decadeShare(sides[1], decade)],
      }))
      .filter((row) => row.shares.some((v) => (v ?? 0) >= MIN_DECADE_SHARE))
  }
  const labels = [
    ...new Set(sides.flatMap((s) => s[part].mostWatched.map((m) => m.label))),
  ]
  const rows = labels.map((text): PairRow => ({
    label: text,
    shares: [
      rankedShare(sides[0], part, text),
      rankedShare(sides[1], part, text),
    ],
  }))
  const top = (row: PairRow) => Math.max(...row.shares.map((v) => v ?? 0))
  const sum = (row: PairRow) =>
    row.shares.reduce<number>((a, v) => a + (v ?? 0), 0)
  return rows
    .sort(
      (x, y) =>
        top(y) - top(x) ||
        sum(y) - sum(x) ||
        x.label.localeCompare(y.label, 'pt-BR'),
    )
    .slice(0, MOST_ROWS)
}

/** A share from which a row says something about her films. */
const NOTABLE_SHARE = 0.1

/** Whether a section has something to show (#1428): a row of 10% or more
 * of someone's films, and not every share the same. Six directors at 6%
 * each filled the width with bars that said nothing. */
const standsOut = (rows: readonly PairRow[]) => {
  const shares = rows.flatMap((row) =>
    row.shares.filter((v): v is number => v !== null),
  )
  return shares.some((v) => v >= NOTABLE_SHARE) && new Set(shares).size > 1
}

/** A section with both on one list and one scale: a row per genre,
 * decade or director, a bar for each in her colour with her initial. */
function Paired({
  id,
  title,
  sides,
  rows,
}: {
  id: string
  title: string
  sides: readonly [Shown, Shown]
  rows: readonly PairRow[]
}) {
  const max = Math.max(
    0,
    ...rows.flatMap((row) => row.shares.map((v) => v ?? 0)),
  )
  return (
    <Panel id={id} title={title} lead={COMPARE.shareLead}>
      <div className="flex flex-col gap-md">
        <Legend sides={sides} />
        <PairRows
          caption={COMPARE.caption(title)}
          sides={sides}
          rows={rows.slice(0, PREVIEW)}
          max={max}
        />
        {rows.length > PREVIEW && (
          <ShowAll count={rows.length}>
            <PairRows
              caption={STATS.restCaption(COMPARE.caption(title))}
              sides={sides}
              rows={rows.slice(PREVIEW)}
              max={max}
              start={PREVIEW + 1}
            />
          </ShowAll>
        )}
      </div>
    </Panel>
  )
}

/** Rows of a paired section, on the section's scale `max`; `start`
 * numbers the rest under "Ver todos" after the first ones. */
function PairRows({
  caption,
  sides,
  rows,
  max,
  start,
}: {
  caption: string
  sides: readonly [Shown, Shown]
  rows: readonly PairRow[]
  max: number
  start?: number
}) {
  return (
    <ol
      aria-label={caption}
      data-chart
      start={start}
      className="flex flex-col gap-md"
    >
      {rows.map((row) => (
        <li
          key={row.label}
          className="grid gap-2xs sm:grid-cols-[minmax(0,12rem)_1fr] sm:items-center sm:gap-md"
        >
          <span className="min-w-0 truncate text-body text-ink">
            {row.label}
          </span>
          <span className="flex min-w-0 flex-col gap-2xs">
            {sides.map((shown, index) => (
              <ShareBar
                key={shown.side.person}
                shown={shown}
                share={row.shares[index] ?? null}
                max={max}
              />
            ))}
          </span>
        </li>
      ))}
    </ol>
  )
}

/** Who each colour is, once above the rows. */
function Legend({ sides }: { sides: readonly [Shown, Shown] }) {
  return (
    <ul
      aria-hidden="true"
      className="flex flex-wrap gap-md text-meta text-ink-2"
    >
      {sides.map((shown) => (
        <li key={shown.side.person} className="flex items-center gap-2xs">
          <Avatar person={shown} />
          {capitalized(shown.name)}
        </li>
      ))}
    </ul>
  )
}

/** One side's bar in a row: her initial, the bar on the section's scale
 * and her share; the one empty mark, a dash, for a decade without her
 * films as for a label outside her most watched (#1455). */
function ShareBar({
  shown,
  share,
  max,
}: {
  shown: Shown
  share: number | null
  max: number
}) {
  return (
    <span className="grid grid-cols-[1ch_1fr_4ch] items-center gap-xs">
      <span
        aria-hidden="true"
        className="text-caption font-semibold text-ink-2"
      >
        {shown.initial}
      </span>
      <Bar
        share={share === null || max === 0 ? 0 : share / max}
        color={shown.color}
      />
      <span className="text-right text-meta text-ink tabular-nums">
        <span className="sr-only">{capitalized(shown.name)}: </span>
        {share === null || share === 0 ? (
          <>
            <span aria-hidden="true">{COMPARE.emptyMark}</span>
            <span className="sr-only">
              {share === null ? COMPARE.outside : COMPARE.noFilm}
            </span>
          </>
        ) : (
          COMPARE.share(share)
        )}
      </span>
    </span>
  )
}

// Her Notas against IMDb's (#621): the mean difference, the share above, and two strips, the films she rated most
// above IMDb and most below, each its first five and the rest folded (#1362).

const filmName = (film: CrowdFilm) =>
  `${film.title}${film.year === null ? '' : ` (${film.year})`}`

function FilmRows({
  caption,
  films,
  start,
}: {
  caption: string
  films: ReadonlyArray<CrowdFilm>
  start?: number
}) {
  return (
    <ol aria-label={caption} start={start} className="flex flex-col gap-xs">
      {films.map((film) => (
        <li
          key={film.film}
          className="flex items-baseline justify-between gap-sm border-b border-rule"
        >
          <AppLink
            href={filmPath(film.film)}
            className="inline-flex min-h-11 min-w-0 items-center wrap-anywhere text-body text-ink underline"
          >
            {filmName(film)}
          </AppLink>
          <span className="shrink-0 text-meta text-ink-2 tabular-nums">
            <Stars rating={film.rating} /> ·{' '}
            {STATS.crowd.row(film.imdb, film.difference)}
          </span>
        </li>
      ))}
    </ol>
  )
}

/** Her first five films of a side, the rest folded (#1362). */
function Strip({
  title,
  films,
}: {
  title: string
  films: ReadonlyArray<CrowdFilm>
}) {
  if (films.length === 0) return null
  const rest = films.slice(PREVIEW)
  return (
    <div className="flex min-w-0 flex-col gap-sm">
      <h3 className="font-display text-meta-strong text-ink">{title}</h3>
      <FilmRows caption={title} films={films.slice(0, PREVIEW)} />
      {rest.length > 0 && (
        <ShowAll count={films.length}>
          <FilmRows
            caption={STATS.restCaption(title)}
            films={rest}
            start={PREVIEW + 1}
          />
        </ShowAll>
      )}
    </div>
  )
}

function CrowdSlip({
  crowd,
  who,
}: {
  crowd: StatsCrowd
  /** Whose Notas, by name; null is the one looking (#1428). */
  who: string | null
}) {
  const copy = STATS.crowd
  if (crowd.mean === null || crowd.shareAbove === null) return null
  return (
    <Panel
      id="imdb"
      title={copy.title}
      lead={copy.lead(who, crowd.mean, crowd.shareAbove)}
    >
      <div className="grid gap-lg sm:grid-cols-2">
        <Strip title={copy.above} films={crowd.mostAbove} />
        <Strip title={copy.below} films={crowd.mostBelow} />
      </div>
    </Panel>
  )
}

// The progress of the Estatísticas (#621), Letterboxd's "n de N": each curated list and the top rated, the winners of
// each prize, the Séries de filmes she completed or almost did, her watchlist, and her Listas and those of whom she
// follows (#631). Her Perfil (#627) leaves out the watchlist and the Listas. A row she saw none of says nothing and
// is left out; each group shows its first five and folds the rest (#1362). "Ver na Galeria" asks Explorar for the
// films she has not seen, and Explorar reads that of whoever is logged in: on someone else's page the link keeps only
// the list, and her watchlist has none.

type Progress = Omit<PersonStats['progress'], 'watchlist' | 'filmLists'> &
  Partial<Pick<PersonStats['progress'], 'watchlist' | 'filmLists'>>

interface Row {
  readonly key: string
  readonly titles: Progress['topRated']['titles']
  readonly search: GallerySearch
  readonly label: string
  readonly seen: number
  readonly total: number
  /** What follows "n de N": "completa", "falta X". */
  readonly note?: string
}

/** The Galeria of a row: the films she has not seen, on her own page. */
const unseenIn = (search: GallerySearch, own: boolean): GallerySearch =>
  own ? { ...search, visto: 'nao' } : search

function RowList({
  caption,
  rows,
  start,
  own,
}: {
  caption: string
  rows: ReadonlyArray<Row>
  start?: number
  own: boolean
}) {
  return (
    <ol aria-label={caption} start={start} className="flex flex-col gap-md">
      {rows.map((row) => (
        <li key={row.key}>
          <FoldRow
            rule={false}
            summary={
              <span className="flex min-w-0 flex-1 flex-col gap-2xs">
                <span className="flex flex-wrap items-baseline justify-between gap-x-sm text-body">
                  <span className="min-w-0 wrap-anywhere text-ink">
                    {row.label}
                  </span>
                  <span className="min-w-0 wrap-anywhere text-meta text-ink-2 tabular-nums">
                    {STATS.progress.of(row.seen, row.total)}
                    {row.note === undefined ? '' : ` · ${row.note}`}
                  </span>
                </span>
                <Bar share={row.total > 0 ? row.seen / row.total : 0} />
              </span>
            }
          >
            <StatsTitles
              titles={row.titles}
              search={unseenIn(row.search, own)}
            />
          </FoldRow>
        </li>
      ))}
    </ol>
  )
}

const anySeen = (rows: ReadonlyArray<Row>) => rows.some((row) => row.seen > 0)

function Rows({
  title,
  rows,
  feminine = true,
  own,
}: {
  title: string
  rows: ReadonlyArray<Row>
  own: boolean
  /** Whether the fold says "Ver todas" ("Listas") or "Ver todos". */
  feminine?: boolean
}) {
  const seen = rows.filter((row) => row.seen > 0)
  if (seen.length === 0) return null
  const rest = seen.slice(PREVIEW)
  return (
    <div className="flex flex-col gap-sm">
      <h3 className="font-display text-meta-strong text-ink">{title}</h3>
      <RowList caption={title} rows={seen.slice(0, PREVIEW)} own={own} />
      {rest.length > 0 && (
        <ShowAll
          count={seen.length}
          label={STATS.progress.showAll(seen.length, feminine)}
        >
          <RowList
            caption={STATS.restCaption(title)}
            rows={rest}
            start={PREVIEW + 1}
            own={own}
          />
        </ShowAll>
      )}
    </div>
  )
}

/** A label as a sentence starts: "Trilogia X", not "trilogia X". */
const sentence = (label: string) =>
  label.charAt(0).toUpperCase() + label.slice(1)

const seriesRows = ({ complete, almostComplete }: Progress['series']) => [
  ...complete.map((s) => ({
    ...s,
    label: sentence(s.label),
    search: { saga: s.key },
    note: STATS.progress.complete,
  })),
  ...almostComplete.map(({ missing, ...s }) => ({
    ...s,
    label: sentence(s.label),
    search: { saga: s.key },
    note: STATS.progress.missing(
      `${missing.title}${missing.year === null ? '' : ` (${missing.year})`}`,
    ),
  })),
]

type ProgressSlipProps = {
  progress: Progress
  /** Her slug: a Lista of someone else names its owner. */
  person: string
  /** The year shown; null is all time. */
  year: number | null
  /** Whether the one looking is she. */
  own: boolean
}

function progressRows(progress: Progress, person: string) {
  const copy = STATS.progress
  const { topRated } = progress
  const lists: ReadonlyArray<Row> = [
    ...progress.lists.map((list) => ({
      ...list,
      label: copy.listName(list.label),
      search: { curadoria: list.key },
    })),
    ...(topRated.total > 0
      ? [
          {
            key: 'top-rated',
            search: { maior_nota: 'sim' as const },
            label: copy.topRated(topRated.total),
            ...topRated,
          },
        ]
      : []),
  ]
  const awards = progress.awards.map((award) => ({
    ...award,
    search: { premio: award.key },
  }))
  const series = seriesRows(progress.series)
  const filmLists: ReadonlyArray<Row> = (progress.filmLists ?? []).map(
    (list) => ({
      key: list.id,
      search: { lista_id: list.id },
      titles: list.titles,
      label: list.title,
      seen: list.seen,
      total: list.total,
      ...(list.owner === person ? {} : { note: copy.by(list.ownerName) }),
    }),
  )
  return { lists, awards, series, filmLists }
}

function ProgressSlip({ progress, person, year, own }: ProgressSlipProps) {
  const copy = STATS.progress
  const { watchlist } = progress
  const { lists, awards, series, filmLists } = progressRows(progress, person)
  if (
    ![filmLists, lists, awards, series].some(anySeen) &&
    (watchlist?.listed ?? 0) === 0
  )
    return null
  return (
    <Panel id="progresso" title={copy.title} lead={copy.lead(year)}>
      <Rows title={copy.lists} rows={lists} own={own} />
      <Rows title={copy.awards} rows={awards} feminine={false} own={own} />
      <Rows title={copy.series} rows={series} own={own} />
      <Rows title={copy.filmLists} rows={filmLists} own={own} />
      {watchlist !== undefined && watchlist.listed > 0 && (
        <div className="flex flex-col gap-sm">
          <h3 className="font-display text-meta-strong text-ink">
            {copy.watchlist}
          </h3>
          <FoldRow
            rule={false}
            summary={
              <span className="text-body text-ink">
                {copy.watchlistLead(
                  watchlist.current,
                  watchlist.listed,
                  watchlist.seen,
                  year,
                )}
              </span>
            }
          >
            <StatsTitles
              titles={watchlist.titles}
              search={own ? { lista: 'sim', visto: 'nao' } : null}
            />
          </FoldRow>
        </div>
      )}
    </Panel>
  )
}

type ShowsSectionsProps = {
  shows: StatsShows
  /** The year of the tab; null is all time. */
  year: number | null
  /** Whether the page's one "Mais vistos / Maior nota" (#1289) goes above
   * these rankings. */
  switchHere?: boolean
}

// Her Séries de TV in the Estatísticas (#629, map #586), apart from the
// films: how many shows and episodes, the hours of episodes, the shows
// started and finished, episodes per month (a year) or per year (all
// time), the shows with the most episodes, the creators and the genres
// (a list where every count is 1 left out, #1289).
// The page shows them under "Séries" and "Tudo".

function ShowsSections({
  shows,
  year,
  switchHere = false,
}: ShowsSectionsProps) {
  const copy = STATS.shows
  const creators = telling(shows.creators)
  const genres = telling(shows.genres)
  return (
    <>
      <ShowTiles shows={shows} year={year} />
      <Periods shows={shows} year={year} />
      {shows.mostWatched.length > 0 && (
        <Panel id="series-mais-vistas" title={copy.mostWatched}>
          <BarList
            caption={copy.mostWatchedCaption}
            items={shows.mostWatched.map((show) => ({
              label: copy.label(
                show.title ?? show.showId,
                show.year,
                show.endYear,
              ),
              value: show.episodes,
              href: filmPath(show.showId),
            }))}
          />
        </Panel>
      )}
      <Finished shows={shows} />
      {switchHere && (creators || genres) && <RankingViewSwitch />}
      {creators && (
        <RankingSlip
          id="series-criadores"
          title={copy.creators}
          ranking={shows.creators}
          unit={copy.unit}
        />
      )}
      {genres && (
        <RankingSlip
          id="series-generos"
          title={copy.genres}
          ranking={shows.genres}
          unit={copy.unit}
        />
      )}
    </>
  )
}

/** The séries she finished, each with its day. */
function Finished({ shows }: { shows: ShowsSectionsProps['shows'] }) {
  const copy = STATS.shows
  if (shows.finished.length === 0) return null
  return (
    <Panel id="series-terminadas" title={copy.finished}>
      <ul className="flex flex-col gap-sm">
        {shows.finished.map((show) => (
          <li key={show.showId} className="flex flex-col gap-2xs">
            <AppLink
              href={filmPath(show.showId)}
              className="wrap-anywhere text-body text-ink underline"
            >
              {show.title ?? show.showId}
            </AppLink>
            <span className="text-meta text-ink-2 tabular-nums">
              {copy.finishedOn(show.date)}
            </span>
          </li>
        ))}
      </ul>
    </Panel>
  )
}

function ShowTiles({
  shows,
  year,
}: {
  shows: StatsShows
  year: number | null
}) {
  const { tiles } = STATS.shows
  const hours = Math.round(shows.minutes / 60)
  return (
    <div className="flex flex-col gap-sm">
      <div className="grid grid-cols-2 gap-sm sm:grid-cols-4">
        <StatTile value={shows.shows} label={tiles.shows(shows.shows)} />
        <StatTile
          value={shows.episodes}
          label={tiles.episodes(shows.episodes)}
        />
        <StatTile value={hours} label={tiles.hours(hours)} />
        <StatTile
          value={shows.finished.length}
          label={tiles.finished(shows.finished.length)}
        />
      </div>
      <p className="text-meta text-ink-2">
        {STATS.shows.started(shows.started, year)}
        {shows.withoutDuration > 0 &&
          ` ${STATS.shows.withoutDuration(shows.withoutDuration)}`}
      </p>
    </div>
  )
}

function Periods({ shows, year }: { shows: StatsShows; year: number | null }) {
  const copy = STATS.shows
  const byMonth = year !== null
  const items = byMonth
    ? shows.months.map((m) => ({
        label: monthName(m.month),
        value: m.episodes,
      }))
    : shows.years.map((y) => ({ label: String(y.year), value: y.episodes }))
  if (items.every((item) => item.value === 0)) return null
  return (
    <Panel id="episodios" title={byMonth ? copy.months : copy.years}>
      <Columns
        caption={byMonth ? copy.months : copy.years}
        head={byMonth ? copy.monthsHead : copy.yearsHead}
        items={items}
      />
    </Panel>
  )
}

// The year tabs of the Estatísticas (#621): "Tudo", then each year she has an Assistida in, the latest first. Each
// tab is a link (`?ano=2025`). A year with her Retrospectiva on offer (#624)
// leads to it under the tabs; in the app every year tab does, since the Retrospectiva of a year not offered yet says
// when it opens, and "Tudo" leads to the latest one on offer (#927). The kind switch (#629) sits above them. On her
// Perfil (#627) the links are the public ones. With the JavaScript, the router opens a tab in place, read ahead when
// the finger goes down on it (`data-route`, #1041).

/** Where a tab and a Retrospectiva lead. */
interface StatsLinks {
  readonly stats: (slug: string, year: number | null, kind: StatsKind) => string
  readonly review: (slug: string, year: number, kind: StatsKind) => string
  /** The Retrospectiva page tells a year not offered yet too (#927), so
   * every year tab leads to it. */
  readonly anyYear?: boolean
}

// The year shown is her choice: the chosen look (#1283).
const TAB = formButtonClass({ variant: 'option', className: CHOSEN_CURRENT })

const KINDS: ReadonlyArray<StatsKind> = ['films', 'shows', 'all']

/** "Filmes / Séries / Tudo" (#629): what the page counts, each a link
 * (`?tipo=series`). */
function StatsKindTabs({
  current,
  href,
}: {
  current: StatsKind
  href: (kind: StatsKind) => string
}) {
  return (
    <div className="max-w-96">
      <SegmentedLinks
        route
        label={STATS.kinds.label}
        options={KINDS.map((kind) => ({
          href: href(kind),
          label: STATS.kinds[kind],
          current: kind === current,
        }))}
      />
    </div>
  )
}

const OWN_LINKS: StatsLinks = {
  stats: statsPath,
  review: yearInReviewPath,
  anyYear: true,
}

/** The Retrospectiva the tabs lead to: the year shown, or all time the
 * latest on offer; null for none. */
const reviewOf = (
  current: number | null,
  reviewYears: ReadonlyArray<number>,
  links: StatsLinks,
) =>
  current === null
    ? (reviewYears[0] ?? null)
    : links.anyYear === true || reviewYears.includes(current)
      ? current
      : null

function focusReview(link: HTMLAnchorElement | null) {
  if (link && window.location.hash === '#' + link.id) link.focus()
}

/** The way to a year's Retrospectiva, in the link's colour with its
 * chevron (#1455). */
function ReviewLink({ year, href }: { year: number; href: string }) {
  return (
    <AppLink
      id={'retrospectiva-' + year}
      ref={focusReview}
      href={href}
      className="inline-flex min-h-11 items-center gap-1 text-control-s text-brand-ink underline-offset-4 hover:underline"
    >
      {YEAR_IN_REVIEW.link.year(year)}
      <Icon name="chevronRight" size={18} className="shrink-0" />
    </AppLink>
  )
}

function StatsYearTabs({
  slug,
  years,
  current,
  reviewYears,
  kind = 'films',
  links = OWN_LINKS,
}: {
  slug: string
  /** Her years with an Assistida or a dated episode, the oldest first. */
  years: ReadonlyArray<number>
  /** The year shown; null is all time. */
  current: number | null
  /** The years of her Retrospectivas on offer, the latest first. */
  reviewYears: ReadonlyArray<number>
  /** What the page counts (#629), kept by every tab. */
  kind?: StatsKind
  /** The app's pages unless said. */
  links?: StatsLinks
}) {
  if (years.length === 0 && current === null) return null
  const tabs = [
    null,
    ...new Set(
      [...(current === null ? [] : [current]), ...years].sort((a, b) => b - a),
    ),
  ]
  const review = reviewOf(current, reviewYears, links)
  return (
    <div className="flex flex-col items-start gap-md">
      <YearTabs
        tabs={tabs}
        current={current}
        pathOf={(year) => links.stats(slug, year, kind)}
      />
      {review !== null && (
        <ReviewLink year={review} href={links.review(slug, review, kind)} />
      )}
    </div>
  )
}

export function YearTabs({
  tabs,
  current,
  pathOf,
}: {
  tabs: readonly (number | null)[]
  current: number | null
  pathOf: (year: number | null) => string
}) {
  return (
    <nav aria-label={STATS.tabs.label} className="flex flex-wrap gap-sm">
      {tabs.map((year) => (
        <AppLink
          key={year ?? 'all'}
          href={pathOf(year)}
          data-route
          aria-current={year === current ? 'page' : undefined}
          className={TAB}
        >
          {year ?? STATS.tabs.all}
        </AppLink>
      ))}
    </nav>
  )
}

// A Pessoa's Estatísticas (#620, map #586), at `/pessoas/<slug>/estatisticas`: the year tabs (#621), the tiles
// (films, hours, directors, countries) and the progress on the lists right under them (#1455), the calendar, how her
// Notas spread and stand against IMDb's, the decades, each ranking under the page's one "Mais vistos / Maior nota"
// (#1289), the crew's in one card (#1455), and the films she saw more than once. A section the page does not know is
// skipped, so the engine can add one before the page shows it. Above the year tabs, "Filmes / Séries / Tudo" (#629)
// picks what it counts, once she has a Série de TV.

type StatsScreenProps = {
  slug: string
  /** Meu gosto's Dono looking at her own. */
  own: boolean
  /** Null when the engine cannot run here. */
  page: StatsPage | null
  /** What the page counts (#629); the films unless said. */
  kind?: StatsKind
}

export function StatsScreen({
  slug,
  own,
  page,
  kind = 'films',
}: StatsScreenProps) {
  const name = page?.name ?? slug
  const year = yearOf(page)
  const back = useBack({
    href: own ? YOU_BACK.href : personPath(slug, own),
    label: STATS.back(own, name),
  })
  return (
    <Screen
      title={STATS.title(own, name)}
      lead={STATS.lead(own, name, year)}
      back={back}
      wide
    >
      {page !== null && (
        <PeriodTabs
          stats={page.stats}
          kind={kind}
          kindHref={(k) => statsPath(slug, year, k)}
        >
          <StatsYearTabs
            slug={slug}
            years={page.stats.tabs.years}
            current={year}
            reviewYears={page.reviewYears}
            kind={kind}
          />
        </PeriodTabs>
      )}
      {page === null ? (
        <Alert>{STATS.unavailable}</Alert>
      ) : (
        <StatsBody
          stats={page.stats}
          year={year}
          kind={kind}
          own={own}
          name={name}
          noFilms={
            year === null ? (
              <Empty slug={slug} own={own} name={name} />
            ) : (
              <p className="text-ink-2">{STATS.emptyYear(own, name, year)}</p>
            )
          }
        />
      )}
    </Screen>
  )
}

function Empty({
  slug,
  own,
  name,
}: {
  slug: string
  own: boolean
  name: string
}) {
  return (
    <div className="flex flex-col items-start gap-md">
      <p className="text-ink-2">{STATS.empty(own, name)}</p>
      <AppLink href={importsPath(slug, own)} className={buttonClass()}>
        {STATS.importLink}
      </AppLink>
    </div>
  )
}

/** The kind switch over the year tabs, once she has a Série de TV or the
 * page counts more than films. */
function PeriodTabs({
  stats,
  kind,
  kindHref,
  children,
}: {
  stats: Pick<ShownStats, 'tabs'>
  kind: StatsKind
  kindHref: (kind: StatsKind) => string
  children: ReactNode
}) {
  const switchable = kind !== 'films' || stats.tabs.shows
  return (
    <div className="flex flex-col gap-md">
      {switchable && <StatsKindTabs current={kind} href={kindHref} />}
      {children}
    </div>
  )
}

/** The page under the tabs: the films, her Séries de TV, or both, under
 * one "Mais vistos / Maior nota" for all their rankings (#1289). */
function StatsBody(props: Parameters<typeof KindBody>[0]) {
  return (
    <RankingViewProvider>
      <KindBody {...props} />
    </RankingViewProvider>
  )
}

function KindBody({
  stats,
  year,
  kind,
  own,
  name,
  noFilms,
}: {
  stats: ShownStats
  year: number | null
  kind: StatsKind
  own: boolean
  name: string
  /** What the films say when there are none. */
  noFilms: ReactNode
}) {
  const films = stats.totals.films > 0
  const shows = hasShows(stats.shows)
  const who = own ? null : name
  const noShows = (
    <p className="text-ink-2">{STATS.shows.empty(own, name, year)}</p>
  )
  if (kind === 'films')
    return films ? (
      <StatsSections stats={stats} year={year} who={who} switchHere />
    ) : (
      noFilms
    )
  if (kind === 'shows')
    return shows ? (
      <ShowsSections shows={stats.shows} year={year} switchHere />
    ) : (
      noShows
    )
  if (!films && !shows) return noFilms
  return (
    <AllBody
      stats={stats}
      year={year}
      who={who}
      noFilms={noFilms}
      noShows={noShows}
    />
  )
}

/** "Tudo": the tiles of both, then the films' sections and the séries'. */
function AllBody({
  stats,
  year,
  who,
  noFilms,
  noShows,
}: {
  stats: ShownStats
  year: number | null
  who: string | null
  noFilms: ReactNode
  noShows: ReactNode
}) {
  const films = stats.totals.films > 0
  const shows = hasShows(stats.shows)
  // The one switch goes above the first ranking of the page.
  const filmsSwitch = films && rankingsOf(stats).length > 0
  return (
    <>
      <AllTiles stats={stats} />
      {films ? (
        <StatsSections
          stats={stats}
          year={year}
          who={who}
          switchHere={filmsSwitch}
        />
      ) : (
        noFilms
      )}
      <h2 className="font-display text-row-title text-ink">
        {STATS.shows.title}
      </h2>
      {shows ? (
        <ShowsSections
          shows={stats.shows}
          year={year}
          switchHere={!filmsSwitch}
        />
      ) : (
        noShows
      )}
    </>
  )
}

/** "Tudo": the hours of films and episodes together. */
function AllTiles({ stats }: { stats: ShownStats }) {
  const hours = Math.round((stats.totals.minutes + stats.shows.minutes) / 60)
  const { tiles } = STATS
  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-sm">
      <StatTile
        value={stats.shows.shows}
        label={STATS.shows.tiles.shows(stats.shows.shows)}
      />
      <StatTile value={hours} label={STATS.all.hours(hours)} />
      <StatTile
        value={stats.totals.films}
        label={tiles.films(stats.totals.films)}
      />
      <StatTile
        value={stats.shows.episodes}
        label={STATS.shows.tiles.episodes(stats.shows.episodes)}
      />
    </div>
  )
}

/** The year of the page's tab; null is all time. */
const yearOf = (page: StatsPage | null) =>
  page === null || page.stats.period === 'all' ? null : page.stats.period.year

/** The sections a page shows: her own, or her Perfil's (#627), without
 * the watchlist. */
type ShownStats = Omit<PersonStats, 'list' | 'progress' | 'kind'> & {
  readonly progress: ComponentProps<typeof ProgressSlip>['progress']
}

/** Every section of the page, in order. */
function StatsSections({
  stats,
  year,
  who,
  switchHere,
}: {
  stats: ShownStats
  year: number | null
  /** Whose page it is, by name; null is the one looking (#1428). */
  who: string | null
  /** Whether the page's one switch goes above these rankings. */
  switchHere: boolean
}) {
  const rankings = rankingsOf(stats)
  return (
    <>
      <StatsTiles totals={stats.totals} />
      <ProgressSlip
        progress={stats.progress}
        person={stats.person}
        year={year}
        own={who === null}
      />
      <CalendarSlip calendar={stats.calendar} year={year} />
      <StatsRatings ratings={stats.ratings} />
      <CrowdSlip crowd={stats.crowd} who={who} />
      <Decades decades={stats.decades} />
      {switchHere && rankings.length > 0 && <RankingViewSwitch />}
      <Rankings rankings={rankings} />
      <MostWatched films={stats.mostWatchedFilms} />
    </>
  )
}

/** Whether a ranking is a part of the crew, which share one card. */
const isCrew = (ranking: ShownRanking) => ranking.id.startsWith('crew-')

/** The rankings in order, the crew's in one card where its first was
 * (#1455); a lone part of the crew keeps its own. */
function Rankings({ rankings }: { rankings: readonly ShownRanking[] }) {
  const crew = rankings.filter(isCrew)
  return rankings.map((one) => {
    if (crew.length > 1 && isCrew(one))
      return one === crew[0] ? <CrewSlip key="crew" parts={crew} /> : null
    return (
      <RankingSlip
        key={one.id}
        id={one.id}
        title={one.title}
        ranking={one.ranking}
      />
    )
  })
}

function StatsTiles({ totals }: { totals: ShownStats['totals'] }) {
  const hours = Math.round(totals.minutes / 60)
  const { tiles } = STATS
  return (
    <div className="flex flex-col gap-sm">
      <div className="grid grid-cols-2 gap-sm sm:grid-cols-4">
        <StatTile value={totals.films} label={tiles.films(totals.films)} />
        <StatTile value={hours} label={tiles.hours(hours)} />
        <StatTile
          value={totals.directors}
          label={tiles.directors(totals.directors)}
        />
        <StatTile
          value={totals.countries}
          label={tiles.countries(totals.countries)}
        />
      </div>
      {totals.films > 0 && (
        <p className="text-meta text-ink-2 tabular-nums">
          {STATS.viewings(totals.films, totals.viewings)}
        </p>
      )}
      {totals.withoutDuration > 0 && (
        <p className="text-meta text-ink-2">
          {STATS.withoutDuration(totals.withoutDuration)}
        </p>
      )}
    </div>
  )
}

function StatsRatings({ ratings }: { ratings: PersonStats['ratings'] }) {
  const copy = STATS.ratings
  return (
    <Panel
      id="notas"
      title={copy.title}
      lead={
        ratings.mean === null
          ? copy.none(ratings.showRatings)
          : copy.lead(ratings.count, ratings.mean, ratings.showRatings)
      }
    >
      {ratings.count > 0 && (
        <Histogram
          caption={copy.caption}
          counts={ratings.buckets.map((bucket) => bucket.count)}
        />
      )}
    </Panel>
  )
}

function Decades({ decades }: { decades: PersonStats['decades'] }) {
  const copy = STATS.decades
  if (decades.length === 0) return null
  return (
    <Panel id="decadas" title={copy.title}>
      <Columns
        caption={copy.caption}
        head={copy.head}
        slot={48}
        items={decades.map((d) => ({
          label: String(d.decade),
          value: d.films,
          details: (
            <StatsTitles titles={d.titles} search={{ decada: d.decade }} />
          ),
        }))}
      />
    </Panel>
  )
}

function MostWatched({ films }: { films: PersonStats['mostWatchedFilms'] }) {
  const copy = STATS.mostWatchedFilms
  if (films.length === 0) return null
  return (
    <Panel id="filmes-mais-vistos" title={copy.title}>
      <BarList
        caption={copy.caption}
        items={films.map((film) => ({
          label: `${film.title ?? film.filmId}${film.year === null ? '' : ` (${film.year})`}`,
          value: film.viewings,
          href: filmPath(film.filmId),
        }))}
      />
    </Panel>
  )
}

const isRanking = (value: unknown): value is StatsRanking =>
  typeof value === 'object' &&
  value !== null &&
  Array.isArray((value as Partial<StatsRanking>).mostWatched) &&
  Array.isArray((value as Partial<StatsRanking>).highestRated)

/** The languages as one says them: "hindi", not "língua hindi" (#1044). */
const spoken = (ranking: StatsRanking): StatsRanking => {
  const say = (items: StatsRanking['mostWatched']) =>
    items.map((item) => ({ ...item, label: languageName(item.label) }))
  return {
    ...ranking,
    mostWatched: say(ranking.mostWatched),
    highestRated: say(ranking.highestRated),
  }
}

/** The rankings the copy names that the engine returned with films,
 * without those where every item has one film (#1289). */
function rankingsOf(stats: ShownStats): ShownRanking[] {
  const sections: Readonly<Record<string, unknown>> = stats
  return STATS.rankings.flatMap(({ section, part, title }) => {
    const value = sections[section]
    const ranking =
      part === undefined || typeof value !== 'object' || value === null
        ? value
        : (value as Readonly<Record<string, unknown>>)[part]
    return isRanking(ranking) && telling(ranking)
      ? [
          {
            id: part === undefined ? section : `${section}-${part}`,
            title,
            ranking: section === 'languages' ? spoken(ranking) : ranking,
          },
        ]
      : []
  })
}

// Her Retrospectiva's image to share (#628): "Compartilhar" opens the system share sheet with the PNG itself where
// the browser shares files (a phone), else saves it as "Baixar imagem" does. "Baixar imagem" is a plain link. Dismissing the sheet says nothing. On her own Retrospectiva and on her
// Perfil's (#1044).

const noSubscription = () => () => {}

/** After hydration: the share button needs the script. */
const useHydrated = () =>
  useSyncExternalStore(
    noSubscription,
    () => true,
    () => false,
  )

/** Saves the file through a link the page never shows. */
function save(file: File) {
  const url = URL.createObjectURL(file)
  const link = document.createElement('a')
  link.href = url
  link.download = file.name
  link.click()
  URL.revokeObjectURL(url)
}

/** Shares the image, or saves it where the browser cannot share files;
 * false when it did not come. */
async function shareImage(
  href: string,
  fileName: string,
  title: string,
): Promise<boolean> {
  let file: File
  try {
    const response = await fetch(href)
    if (!response.ok) return false
    file = new File([await response.blob()], fileName, { type: 'image/png' })
  } catch {
    return false
  }
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title })
      return true
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError')
        return true
    }
  }
  save(file)
  return true
}

function YearInReviewShare({
  href,
  fileName,
  title,
}: {
  /** The story image (1080×1920). */
  href: string
  fileName: string
  /** The share sheet's title. */
  title: string
}) {
  const copy = YEAR_IN_REVIEW_CARD.share
  const hydrated = useHydrated()
  const [failed, setFailed] = useState(false)
  return (
    <div className="flex flex-col gap-xs">
      <div className="flex flex-wrap gap-sm">
        {hydrated && (
          <Button
            type="button"

            onClick={async () =>
              setFailed(!(await shareImage(href, fileName, title)))
            }
          >
            {copy.share}
          </Button>
        )}
        <AppLink
          href={href}
          download={fileName}
          className={buttonClass({ variant: 'secondary' })}
        >
          {copy.download}
        </AppLink>
      </div>
      <p role="status" className="text-meta text-ink-2 empty:hidden">
        {failed && copy.failed}
      </p>
    </div>
  )
}

// A Pessoa's Retrospectiva (#624, map #586), at
// `/pessoas/<slug>/retrospectiva/<ano>`: her year as a story read top to
// bottom in the page's column (#1044: a narrower one sat off the title), the poster as its image (DESIGN.md, Fita):
// the numbers, the first film, the milestones, her top 5, who appeared
// most, the year in numbers, her Sessions, and the last film. Her Perfil
// (#627) tells the same story without her Sessions. "Filmes / Séries /
// Tudo" (#629) picks the films, her Séries de TV of the year, or both.

type Covers = YearInReviewPage['covers']

/** Her story, with her Sessions on her own page only. */
type ShownReview = YearStory &
  Partial<Pick<YearInReview, 'sessions' | 'favouriteChoice'>>

function PersonalShare({
  slug,
  name,
  year,
  kind,
}: {
  slug: string
  name: string
  year: number
  kind: StatsKind
}) {
  return (
    <>
      <AppLink
        className={formButtonClass({ variant: 'link' })}
        href={publicYearInReviewPath(slug, year, kind)}
      >
        Ver como aparece no Perfil
      </AppLink>
      <YearInReviewShare
        href={publicYearInReviewImagePath(slug, year, 'story')}
        fileName={YEAR_IN_REVIEW_CARD.share.fileName(slug, year)}
        title={YEAR_IN_REVIEW_CARD.share.title(name, year)}
      />
    </>
  )
}

export function YearInReviewScreen({
  slug,
  own,
  year,
  page,
  kind = 'films',
}: {
  slug: string
  /** Meu gosto's Dono looking at her own. */
  own: boolean
  year: number
  /** `soon` for a year not offered yet (#927); null when the engine cannot
   * run here. */
  page: YearInReviewPage | YearInReviewSoon | null
  /** What the story counts (#629); the films unless said. */
  kind?: StatsKind
}) {
  const name = page?.name ?? slug
  return (
    <Screen
      title={YEAR_IN_REVIEW.title(own, name, year)}
      lead={YEAR_IN_REVIEW.lead(own, name, year)}
      back={{
        href: statsPath(slug, year, kind) + '#retrospectiva-' + year,
        label: YEAR_IN_REVIEW.back,
      }}
    >
      {page === null ? (
        <Alert>{YEAR_IN_REVIEW.unavailable}</Alert>
      ) : 'soon' in page ? (
        <ReviewSoon
          text={YEAR_IN_REVIEW.soon(own, name, year)}
          statsHref={statsPath(slug, year, kind) + '#retrospectiva-' + year}
        />
      ) : (
        <ReviewBody
          review={page.review}
          covers={page.covers}
          kind={kind}
          kindHref={(k) => yearInReviewPath(slug, year, k)}
          empty={(k) =>
            k === 'shows'
              ? YEAR_IN_REVIEW.shows.empty(own, name, year)
              : YEAR_IN_REVIEW.empty(own, name, year)
          }
        >
          {/* Her own story's image to share, as on her Perfil (#1044):
              the Perfil's image, which she always sees. */}
          {own && (
            <PersonalShare slug={slug} name={name} year={year} kind={kind} />
          )}
        </ReviewBody>
      )}
    </Screen>
  )
}

/** A year not offered yet (#927): when its Retrospectiva opens, and its
 * Estatísticas meanwhile. */
function ReviewSoon({
  text,
  statsHref,
}: {
  text: {
    readonly title: string
    readonly body: string
    /** The words of the link to the year's Estatísticas. */
    readonly link?: string
  }
  /** The year's Estatísticas; none when there is no page for them. */
  statsHref?: string
}) {
  return (
    <section className="flex flex-col gap-sm">
      <h2 className="text-title-m text-fg">{text.title}</h2>
      <p className="text-ink-2">{text.body}</p>
      {statsHref !== undefined && text.link !== undefined && (
        <AppLink
          href={statsHref}
          className={buttonClass({
            variant: 'quiet',
            className: '-ml-2 gap-1 self-start',
          })}
        >
          {text.link}
          <Icon name="chevronRight" size={18} className="shrink-0" />
        </AppLink>
      )}
    </section>
  )
}

/** Whether the story has anything of the kind to tell. */
const reviewHas = (review: YearStory, kind: StatsKind) =>
  kind === 'films'
    ? review.totals.viewings > 0
    : kind === 'shows'
      ? hasShows(review.shows)
      : review.totals.viewings > 0 || hasShows(review.shows)

/** The kind switch, once she has a Série de TV in the year, and the story
 * of the kind, or what it says without one. */
function ReviewBody({
  review,
  covers,
  kind,
  kindHref,
  empty,
  children,
}: {
  review: ShownReview
  covers: Covers
  kind: StatsKind
  kindHref: (kind: StatsKind) => string
  empty: (kind: StatsKind) => string
  /** Over the story when it has one: the Perfil's share (#628). */
  children?: React.ReactNode
}) {
  const switchable = kind !== 'films' || hasShows(review.shows)
  return (
    <>
      {switchable && <StatsKindTabs current={kind} href={kindHref} />}
      {reviewHas(review, kind) ? (
        <>
          {children}
          <YearStoryView review={review} covers={covers} kind={kind} />
        </>
      ) : (
        <p className="text-ink-2">{empty(kind)}</p>
      )}
    </>
  )
}

/** The story's chapters: one under the other, and two to a line from 900px
 * (#2962), under the numbers, which take the whole line. */
const STORY =
  'flex w-full flex-col gap-2xl min-[900px]:grid min-[900px]:grid-cols-2 min-[900px]:*:first:col-span-2 min-[900px]:*:last:even:col-span-2'

/** The story, read top to bottom. */
function YearStoryView({
  review,
  covers,
  kind = 'films',
}: {
  review: ShownReview
  covers: Covers
  /** The films, her shows of the year (#629), or both. */
  kind?: StatsKind
}) {
  if (kind === 'shows')
    return (
      <div className="flex w-full flex-col gap-2xl">
        <ShowsChapter shows={review.shows} />
      </div>
    )
  return (
    <FilmsStory review={review} covers={covers}>
      {kind === 'all' && hasShows(review.shows) && (
        <ShowsChapter shows={review.shows} />
      )}
    </FilmsStory>
  )
}

/** Her films of the year, with her shows (#629) before the last film. */
function FilmsStory({
  review,
  covers,
  children,
}: {
  review: ShownReview
  covers: Covers
  children: React.ReactNode
}) {
  const copy = YEAR_IN_REVIEW
  return (
    <div className={STORY}>
      <YearInReviewTiles totals={review.totals} />
      {review.first && (
        <Chapter id="primeiro" title={copy.first}>
          <Viewed viewing={review.first} year={review.year} covers={covers} />
        </Chapter>
      )}
      {review.milestones.length > 0 && (
        <Chapter id="marcos" title={copy.milestones}>
          <ol className="flex flex-col gap-md">
            {review.milestones.map((viewing) => (
              <li key={viewing.count} className="flex flex-col gap-xs">
                <p className="font-display text-meta-strong text-ink">
                  {copy.milestone(viewing.count)}
                </p>
                <Viewed viewing={viewing} year={review.year} covers={covers} />
              </li>
            ))}
          </ol>
        </Chapter>
      )}
      {review.top.length > 0 && <Top top={review.top} covers={covers} />}
      <People director={review.director} actor={review.actor} />
      <Numbers review={review} />
      {review.sessions !== undefined && (
        <Sessions
          count={review.sessions}
          choice={review.favouriteChoice ?? null}
          covers={covers}
        />
      )}
      {children}
      {review.last && (
        <Chapter id="ultimo" title={copy.last}>
          <Viewed viewing={review.last} year={review.year} covers={covers} />
        </Chapter>
      )}
    </div>
  )
}

function Chapter({
  id,
  title,
  children,
}: {
  id: string
  title: string
  children: React.ReactNode
}) {
  return (
    <Panel id={id} title={title}>
      {children}
    </Panel>
  )
}

const titleOf = (film: { title: string | null; filmId: string }) =>
  film.title ?? film.filmId

const labelOf = (film: StatsFilm) =>
  `${titleOf(film)}${film.year === null ? '' : ` (${film.year})`}`

/** The film's tape, small, beside the words about it: the card is as
 * big as what it says (#1370), not a 200px spine in a wide panel. */
function FilmLine({
  film,
  covers,
  children,
}: {
  film: { filmId: string; title: string | null }
  covers: Covers
  children: React.ReactNode
}) {
  return (
    <div className="flex items-center gap-md">
      <FilmCover
        small
        poster={covers[film.filmId] ?? null}
        title={titleOf(film)}
        sizes="64px"
        className="w-16 shrink-0"
      />
      <p className="flex min-w-0 flex-col gap-2xs">{children}</p>
    </div>
  )
}

/** The film, its title and the day she saw it. */
function Viewed({
  viewing,
  year,
  covers,
}: {
  viewing: ReviewViewing
  year: number
  covers: Covers
}) {
  return (
    <FilmLine film={viewing} covers={covers}>
      <AppLink
        href={titlePath(viewing.filmId, 'film')}
        className="wrap-anywhere text-body text-ink underline"
      >
        {labelOf(viewing)}
      </AppLink>
      <span className="text-meta text-ink-2 tabular-nums">
        {shortDate(viewing.date, year)}
      </span>
    </FilmLine>
  )
}

function YearInReviewTiles({ totals }: { totals: YearInReview['totals'] }) {
  const hours = Math.round(totals.minutes / 60)
  const { tiles } = YEAR_IN_REVIEW
  return (
    <div className="flex flex-col gap-sm">
      <div className="grid grid-cols-3 gap-sm">
        <StatTile value={totals.films} label={tiles.films(totals.films)} />
        <StatTile value={hours} label={tiles.hours(hours)} />
        <StatTile
          value={totals.viewings}
          label={tiles.viewings(totals.viewings)}
        />
      </div>
      {totals.withoutDuration > 0 && (
        <p className="text-meta text-ink-2">
          {YEAR_IN_REVIEW.withoutDuration(totals.withoutDuration)}
        </p>
      )}
    </div>
  )
}

function Top({
  top,
  covers,
}: {
  top: ReadonlyArray<StatsFilm>
  covers: Covers
}) {
  const copy = YEAR_IN_REVIEW
  return (
    <Chapter id="maiores-notas" title={copy.top.title}>
      <ol className="flex flex-col gap-md">
        {top.map((film, i) => (
          <li key={film.filmId} className="flex items-center gap-md">
            <span className="w-6 text-title-m text-fg tabular-nums">
              {i + 1}
            </span>
            <FilmCover
              small
              poster={covers[film.filmId] ?? null}
              title={titleOf(film)}
              sizes="56px"
              className="w-14"
            />
            <span className="flex min-w-0 flex-col gap-2xs">
              <AppLink
                href={titlePath(film.filmId, 'film')}
                className="wrap-anywhere text-body text-ink underline"
              >
                {labelOf(film)}
              </AppLink>
              {film.rating !== null && (
                <Stars rating={film.rating} className="text-meta text-ink-2" />
              )}
            </span>
          </li>
        ))}
      </ol>
    </Chapter>
  )
}

function Person({ role, item }: { role: string; item: StatsItem }) {
  return (
    <div className="flex flex-col gap-2xs">
      <dt className="text-meta text-ink-2">{role}</dt>
      <dd>
        <FoldRow
          rule={false}
          summary={
            <span className="flex min-w-0 flex-col gap-2xs wrap-anywhere">
              <span className="font-display text-meta-strong text-ink">
                {item.label}
              </span>
              <span className="text-meta text-ink-2 tabular-nums">
                {YEAR_IN_REVIEW.people.films(item.films)}
              </span>
            </span>
          }
        >
          <StatsTitles titles={item.titles} search={{ com: item.key }} />
        </FoldRow>
      </dd>
    </div>
  )
}

function People({
  director,
  actor,
}: {
  director: StatsItem | null
  actor: StatsItem | null
}) {
  const copy = YEAR_IN_REVIEW.people
  if (director === null && actor === null) return null
  return (
    <Chapter id="quem-mais-apareceu" title={copy.title}>
      <dl className="grid gap-lg sm:grid-cols-2">
        {director && <Person role={copy.director} item={director} />}
        {actor && <Person role={copy.actor} item={actor} />}
      </dl>
    </Chapter>
  )
}

function Numbers({ review }: { review: YearStory }) {
  const copy = YEAR_IN_REVIEW.numbers
  const { repeats, released, streak, year } = review
  return (
    <Chapter id="em-numeros" title={copy.title}>
      <ul className="flex flex-col gap-sm text-body text-ink">
        <li>{copy.repeats(repeats.first, repeats.repeats)}</li>
        <li>{copy.released(year, released.inYear, released.earlier)}</li>
        {streak && (
          <li>
            {copy.streak(
              streak.weeks,
              shortDate(streak.start, year),
              shortDate(streak.end, year),
            )}
          </li>
        )}
      </ul>
    </Chapter>
  )
}

function Sessions({
  count,
  choice,
  covers,
}: {
  count: number
  choice: ReviewChoice | null
  covers: Covers
}) {
  const copy = YEAR_IN_REVIEW.sessions
  return (
    <Chapter id="sessoes" title={copy.title}>
      <p className="text-body text-ink">{copy.count(count)}</p>
      {choice && (
        <div className="flex flex-col gap-xs">
          <p className="font-display text-meta-strong text-ink">
            {copy.favourite}
          </p>
          <FilmLine
            film={{ filmId: choice.film, title: choice.title }}
            covers={covers}
          >
            <AppLink
              href={titlePath(choice.film, 'film')}
              className="wrap-anywhere text-body text-ink underline"
            >
              {choice.title ?? choice.film}
            </AppLink>
            <span className="text-meta text-ink-2 tabular-nums">
              {choice.rating === null ? (
                copy.liked
              ) : (
                <Stars rating={choice.rating} />
              )}
              {' · '}
              {shortDate(choice.date)}
            </span>
          </FilmLine>
        </div>
      )}
    </Chapter>
  )
}

/** Her Séries de TV of the year (#629): episodes, hours, the shows
 * started, the most watched and those she finished. */
function ShowsChapter({ shows }: { shows: YearStory['shows'] }) {
  const copy = YEAR_IN_REVIEW.shows
  const hours = Math.round(shows.minutes / 60)
  return (
    <Chapter id="series" title={copy.title}>
      <ul className="flex flex-col gap-sm text-body text-ink">
        <li>{copy.lead(shows.episodes, shows.shows)}</li>
        <li>{copy.hours(hours)}</li>
        <li>{copy.started(shows.started)}</li>
      </ul>
      {shows.mostWatched.length > 0 && (
        <div className="flex flex-col gap-xs">
          <p className="font-display text-meta-strong text-ink">{copy.most}</p>
          <ol className="flex flex-col gap-sm">
            {shows.mostWatched.slice(0, 5).map((show, i) => (
              <li key={show.showId} className="flex items-baseline gap-md">
                <span className="w-6 text-title-m text-fg tabular-nums">
                  {i + 1}
                </span>
                <span className="flex min-w-0 flex-col gap-2xs">
                  <AppLink
                    href={titlePath(show.showId, 'show')}
                    className="wrap-anywhere text-body text-ink underline"
                  >
                    {STATS.shows.label(
                      show.title ?? STATS.shows.outsideCatalog,
                      show.year,
                      show.endYear,
                    )}
                  </AppLink>
                  <span className="text-meta text-ink-2 tabular-nums">
                    {copy.episodes(show.episodes)}
                  </span>
                </span>
              </li>
            ))}
          </ol>
        </div>
      )}
      <FinishedChapter shows={shows} />
    </Chapter>
  )
}

function FinishedChapter({ shows }: { shows: YearStory['shows'] }) {
  if (!shows.finished.length) return null
  return (
    <div className="flex flex-col gap-xs">
      <p className="font-display text-meta-strong text-ink">
        {YEAR_IN_REVIEW.shows.finished}
      </p>
      <ul className="flex flex-col gap-2xs text-body text-ink">
        {shows.finished.map((show) => (
          <li key={show.showId}>
            <AppLink
              href={titlePath(show.showId, 'show')}
              className="wrap-anywhere underline"
            >
              {show.title ?? STATS.shows.outsideCatalog}
            </AppLink>
            <span className="text-meta text-ink-2 tabular-nums">
              {' · '}
              {shortDate(show.date, Number(show.date.slice(0, 4)))}
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

// Her Estatísticas on her Perfil (#627, map #586), at `/u/<handle>/estatisticas`, open to anyone who may see the
// Perfil: the sections of her own page over what she may show (no private Diário entry, no watchlist), with the year
// tabs and the way to each Retrospectiva leading to the Perfil's pages. Nothing of a Session or of another Pessoa:
// the engine gives none.

const PUBLIC_LINKS: StatsLinks = {
  stats: publicStatsPath,
  review: publicYearInReviewPath,
}

export function PublicStatsScreen({
  handle,
  page,
  kind = 'films',
}: {
  handle: string
  /** Null when the engine cannot run here. */
  page: PublicStats | null
  /** What the page counts (#629); the films unless said. */
  kind?: StatsKind
}) {
  const name = page?.name ?? handle
  const year = page === null || page.period === 'all' ? null : page.period.year
  return (
    <Screen
      title={STATS.title(false, name)}
      lead={STATS.lead(false, name, year)}
      back={{ href: `/u/${handle}`, label: PUBLIC_STATS.back(name) }}
      wide
    >
      {page !== null && (
        <PeriodTabs
          stats={page}
          kind={kind}
          kindHref={(k) => publicStatsPath(handle, year, k)}
        >
          <StatsYearTabs
            slug={handle}
            years={page.tabs.years}
            current={year}
            reviewYears={page.reviewYears}
            kind={kind}
            links={PUBLIC_LINKS}
          />
        </PeriodTabs>
      )}
      {page === null ? (
        <Alert>{STATS.unavailable}</Alert>
      ) : (
        <StatsBody
          stats={{ ...page, person: page.handle }}
          year={year}
          kind={kind}
          own={false}
          name={name}
          noFilms={
            <p className="text-ink-2">
              {year === null
                ? PUBLIC_STATS.empty(name)
                : STATS.emptyYear(false, name, year)}
            </p>
          }
        />
      )}
    </Screen>
  )
}

// Her Retrospectiva on her Perfil (#627, map #586), at `/u/<handle>/retrospectiva/<ano>`: the story of her own page
// without her Sessions, the Filme escolhido or anyone else, with its image to share (#628) under the title.

export function PublicYearInReviewScreen({
  handle,
  year,
  page,
  kind = 'films',
}: {
  handle: string
  year: number
  /** Null when the engine cannot run here. */
  page: PublicYearInReviewPage | null
  /** What the story counts (#629); the films unless said. */
  kind?: StatsKind
}) {
  const name = page?.review.name ?? handle
  return (
    <Screen
      title={YEAR_IN_REVIEW.title(false, name, year)}
      lead={YEAR_IN_REVIEW.lead(false, name, year)}
      back={{
        href: publicStatsPath(handle, year, kind) + '#retrospectiva-' + year,
        label: YEAR_IN_REVIEW.back,
      }}
    >
      {page === null ? (
        <Alert>{YEAR_IN_REVIEW.unavailable}</Alert>
      ) : (
        <ReviewBody
          review={page.review}
          covers={page.covers}
          kind={kind}
          kindHref={(k) => publicYearInReviewPath(handle, year, k)}
          empty={(k) =>
            k === 'shows'
              ? YEAR_IN_REVIEW.shows.empty(false, name, year)
              : YEAR_IN_REVIEW.empty(false, name, year)
          }
        >
          <YearInReviewShare
            href={publicYearInReviewImagePath(handle, year, 'story')}
            fileName={YEAR_IN_REVIEW_CARD.share.fileName(handle, year)}
            title={YEAR_IN_REVIEW_CARD.share.title(name, year)}
          />
        </ReviewBody>
      )}
    </Screen>
  )
}

/** "Bruno", "Bruno e Iara", "Bruno, Iara e Teo". */
const together = (names: readonly string[]) =>
  names.length <= 1
    ? names.join('')
    : `${names.slice(0, -1).join(', ')} e ${names.at(-1)}`

const GROUP_STATS = {
  /** "Estatísticas de Iara e Teo"; with the Dono who looks, "Suas
   * estatísticas com Iara" (#1096). */
  title: (names: readonly string[]) =>
    names[0] !== YOU
      ? `Estatísticas de ${together(names)}`
      : names.length === 1
        ? 'Suas estatísticas'
        : `Suas estatísticas com ${together(names.slice(1))}`,
  lead: (names: readonly string[]) =>
    names.length === 1
      ? `As Sessões em que ${names[0]} esteve, de todos os tempos: o que pediu, o que viu e quem puxou a escolha.`
      : `As Sessões que ${together(names)} dividiram, de todos os tempos: o que pediram, o que viram e quem puxou a escolha.`,
  unavailable:
    'Não deu para ler as estatísticas agora. Tente de novo daqui a pouco.',
  empty: (names: readonly string[]) =>
    names.length === 1
      ? `${capitalized(names[0] ?? '')} ainda não esteve em nenhuma Sessão.`
      : `${capitalized(together(names))} ainda não dividiram uma Sessão.`,
  newSession: 'Pedir filme',
  tiles: {
    sessions: (n: number) => (n === 1 ? 'Sessão' : 'Sessões'),
    told: (n: number) => (n === 1 ? 'contada' : 'contadas'),
    chosen: (n: number) => (n === 1 ? 'filme escolhido' : 'filmes escolhidos'),
    /** The lists per Sessão as the redos after the first, in whole
     * numbers (#1428): "4,3 listas por Sessão" was the app's word. */
    redos: (versionsPerSession: number) => {
      const n = Math.max(0, Math.round(versionsPerSession - 1))
      return n === 0
        ? 'Em média, cada Sessão ficou com a primeira lista.'
        : `Cada Sessão precisou, em média, de ${statsCount(n)} ${n === 1 ? 'refazer' : 'refazeres'}.`
    },
  },
  chosen: {
    title: 'Filmes escolhidos',
    lead: 'O filme de cada Sessão contada, a mais recente primeiro.',
    none: 'Nenhuma Sessão contada ainda. Conte como foi, e o filme escolhido aparece aqui.',
    caption: 'Filmes escolhidos, com a reação de cada um',
    untitled: 'Filme sem título',
    pickedBy: (names: readonly string[]) => `puxou: ${together(names)}`,
    reaction: (reaction: ReportLevel | null) =>
      reaction === null
        ? 'sem reação'
        : { liked: 'gostou', neutral: 'neutro', disliked: 'não gostou' }[
            reaction
          ],
  },
  pickedBy: {
    title: 'Puxou a escolha',
    lead: 'Quem pôs o filme escolhido em primeiro na Ordem, ou, sem Ordem, quem mais gostava dele. No empate, conta para cada um.',
    caption: 'Filmes escolhidos que cada um puxou',
  },
  swapped: {
    title: 'Mais trocados',
    lead: 'Os filmes trocados em mais Sessões.',
    caption: 'Filmes trocados, em quantas Sessões',
    by: (names: readonly string[]) => `trocado por ${together(names)}`,
  },
  moods: {
    title: 'Climas pedidos',
    caption: 'Climas, em quantas Sessões',
  },
  constraints: {
    title: 'Restrições pedidas',
    caption: 'Restrições, em quantas Sessões',
  },
  satisfaction: {
    title: 'Satisfação',
    lead: 'Depois de cada Sessão contada, quanto cada um gostou das últimas Sessões em grupo, de 0 a 100%. Quem fica atrás pesa mais na próxima escolha.',
    caption: 'Satisfação de cada um depois de cada Sessão contada',
    head: 'Sessão',
  },
  bets: {
    title: 'Apostas',
    lead: 'De cada Aposta mostrada que teve resultado: quantas acertaram.',
    rate: (successes: number, failures: number, rate: number) =>
      `${percent(rate)} · ${statsCount(successes)} ${successes === 1 ? 'acerto' : 'acertos'}, ${statsCount(failures)} ${failures === 1 ? 'fracasso' : 'fracassos'}`,
    none: 'sem Aposta com resultado',
  },
  compatibility: {
    title: 'Compatibilidade',
    lead: 'Quanto as Notas de cada par concordam, nos filmes a que os dois deram Nota.',
    caption: 'Compatibilidade de cada par',
    value: (agreement: number, shared: number) =>
      `${percent(agreement)} · ${statsCount(shared)} ${shared === 1 ? 'filme' : 'filmes'}`,
    few: 'poucos filmes',
  },
}

const GROUP_YEAR_IN_REVIEW = {
  /** The Casa's name, or the group's names. */
  title: (household: string | null, names: readonly string[], year: number) =>
    household === null
      ? `Retrospectiva de ${year} de ${together(names)}`
      : `${household}: Retrospectiva de ${year}`,
  lead: (household: string | null, names: readonly string[], year: number) =>
    household === null
      ? `O ${year} de ${together(names)} no cinema, contado pelas Sessões que dividiram.`
      : `O ${year} no cinema, contado pelas Sessões que saíram desta Casa.`,
  backToHousehold: 'Casa',
  backToGroup: 'Estatísticas do grupo',
  unavailable:
    'Não deu para ler a Retrospectiva agora. Tente de novo daqui a pouco.',
  empty: (household: string | null, names: readonly string[], year: number) =>
    household === null
      ? `${together(names)} não dividiram nenhuma Sessão em ${year}.`
      : `Nenhuma Sessão saiu desta Casa em ${year}.`,
  /** A year not offered yet (#927). */
  soon: (household: string | null, names: readonly string[], year: number) => ({
    title: `Ainda pouco em ${year}`,
    body:
      household === null
        ? `A Retrospectiva de ${year} de ${together(names)} abre em 1º de dezembro de ${year}, com o ano quase inteiro para contar.`
        : `A Retrospectiva de ${year} desta Casa abre em 1º de dezembro de ${year}, com o ano quase inteiro para contar.`,
  }),
  tiles: GROUP_STATS.tiles,
  chosen: GROUP_STATS.chosen,
  liked: {
    title: 'O filme de que mais gostaram',
    mean: 'média',
  },
  divided: {
    title: 'O filme que mais dividiu',
    lead: 'A maior distância entre a reação de um e a de outro.',
  },
  pickedBy: {
    title: GROUP_STATS.pickedBy.title,
    lead: 'Quem pôs o filme escolhido em primeiro na Ordem, ou, sem Ordem, quem mais gostava dele.',
    caption: GROUP_STATS.pickedBy.caption,
  },
  satisfaction: {
    title: 'Satisfação no fim do ano',
    lead: 'Depois da última Sessão contada do ano, quanto cada um gostou das últimas Sessões em grupo. Quem fica atrás pesa mais na próxima escolha.',
    value: (name: string, value: number | null) =>
      value === null
        ? `${name}: sem reação nas últimas Sessões`
        : `${name}: ${percent(value)}`,
    disagreement: (value: number) =>
      `Discordância: ${percent(value)} entre o mais e o menos satisfeito.`,
  },
  bets: GROUP_STATS.bets,
  swapped: {
    title: 'Mais trocados',
    lead: 'Os filmes trocados em mais Sessões do ano.',
    caption: GROUP_STATS.swapped.caption,
    by: GROUP_STATS.swapped.by,
  },
  /** The links to the Retrospectivas on offer, from the Casa's page and
   * the group's Estatísticas. */
  reviews: 'Retrospectivas',
}

// A group's Estatísticas (#623, map #586), at `/estatisticas/grupo?p=a,b`: over the Sessions every Pessoa asked was
// in, the tiles (Sessions, told, films chosen, versions), the Filmes escolhidos with each reaction, who Puxou a
// escolha, the films most Trocado, the Climas and Restrições asked, each one's Satisfação after every told Session,
// her Aposta hit rate and the Compatibilidade of each pair. Each Pessoa keeps one colour, by her order in the
// address.

export function GroupStatsScreen({
  year,
  slugs,
  page,
  viewer,
}: {
  year: number | null
  /** The slugs asked, for the title when the engine cannot run. */
  slugs: readonly string[]
  /** Null when the engine cannot run here. */
  page: GroupStatsPage | null
  /** The slug of the Dono who looks: "você" in the title (#1096). */
  viewer?: string
}) {
  const members = membersOf(
    page?.people ?? slugs.map((slug) => ({ slug, name: slug })),
    viewer,
  )
  const names = viewerFirst(members, viewer)
  // Where she came from (a Pessoa, a Casa, the Compatibilidade), else
  // Você, the tab the page is under (#1039, #1372).
  const back = useBack(YOU_BACK)
  return (
    <Screen
      title={GROUP_STATS.title(names)}
      lead={GROUP_STATS.lead(names) + (year === null ? '' : ' Ano: ' + year)}
      back={back}
      wide
    >
      {page && <GroupYearTabs page={page} year={year} slugs={slugs} />}
      {page && (
        <ReviewYears
          years={
            year === null
              ? page.reviewYears
              : slugs.includes(viewer ?? '')
                ? [year]
                : []
          }
          pathOf={(year) => groupYearInReviewPath(slugs, year)}
        />
      )}
      {page === null ? (
        <GroupStatsAlert>{GROUP_STATS.unavailable}</GroupStatsAlert>
      ) : page.stats.sessions === 0 ? (
        <div className="flex flex-col items-start gap-md">
          <p className="text-ink-2">{GROUP_STATS.empty(names)}</p>
          <NewSessionLink>{GROUP_STATS.newSession}</NewSessionLink>
        </div>
      ) : (
        <GroupStatsSections
          stats={page.stats}
          covers={page.covers}
          members={members}
          names={page.names}
        />
      )}
    </Screen>
  )
}

function GroupYearTabs({
  page,
  year,
  slugs,
}: {
  page: GroupStatsPage
  year: number | null
  slugs: readonly string[]
}) {
  const years = new Set([
    ...page.reviewYears,
    ...page.stats.chosen.map((item) => Number(item.date.slice(0, 4))),
  ])
  if (year !== null) years.add(year)
  return (
    <YearTabs
      tabs={[null, ...[...years].sort((a, b) => b - a)]}
      current={year}
      pathOf={(period) => groupStatsPath(slugs, period)}
    />
  )
}

/** The names for the title and the lead, the Dono who looks first as
 * "você" (#1096): "Suas estatísticas com Iara". */
const viewerFirst = (members: readonly Member[], viewer?: string) =>
  members.some((m) => m.slug === viewer)
    ? [YOU, ...members.filter((m) => m.slug !== viewer).map((m) => m.name)]
    : members.map((m) => m.name)

export function GroupStatsSections({
  stats,
  covers,
  members: asked,
  names,
}: {
  stats: GroupStats
  covers: GroupStatsPage['covers']
  /** The Dono who looks as "você" (#1233). */
  members: readonly Member[]
  names: GroupStatsPage['names']
}) {
  const name = nameIn(asked, names)
  /** Each one as a label starts: "Você". */
  const members = asked.map((m) => ({ ...m, name: capitalized(m.name) }))
  const group = members.length > 1
  return (
    <>
      <GroupStatsTiles stats={stats} />
      <Chosen chosen={stats.chosen} covers={covers} name={name} />
      {stats.pickedBy.length > 0 && (
        <Panel
          id="puxou"
          title={GROUP_STATS.pickedBy.title}
          lead={GROUP_STATS.pickedBy.lead}
        >
          <BarList
            caption={GROUP_STATS.pickedBy.caption}
            items={stats.pickedBy.map((p) => ({
              label: capitalized(name(p.name)),
              value: p.count,
            }))}
          />
        </Panel>
      )}
      <MostSwapped stats={stats} covers={covers} name={name} />
      <Counts id="climas" copy={GROUP_STATS.moods} counts={stats.moods} />
      <Counts
        id="restricoes"
        copy={GROUP_STATS.constraints}
        counts={stats.constraints}
      />
      {group && <Satisfaction points={stats.satisfaction} members={members} />}
      <Bets bets={stats.bets} members={members} />
      {group && <Compatibility pairs={stats.compatibility} members={asked} />}
    </>
  )
}

/** The 10 most swapped films, each with who swapped it (#1428). */
function MostSwapped({
  stats,
  yearly = false,
  covers,
  name,
}: {
  stats: Pick<GroupStats, 'mostSwapped'>
  yearly?: boolean
  covers: GroupStatsPage['covers']
  name: (n: string) => string
}) {
  if (stats.mostSwapped.length === 0) return null
  const copy = yearly ? GROUP_YEAR_IN_REVIEW.swapped : GROUP_STATS.swapped
  const films = yearly ? stats.mostSwapped : stats.mostSwapped.slice(0, 10)
  return (
    <Panel id="trocados" title={copy.title} lead={copy.lead}>
      <BarList
        caption={copy.caption}
        items={films.map((s) => ({
          label: s.title ?? GROUP_STATS.chosen.untitled,
          detail: copy.by(s.by.map((b) => name(b.name))),
          value: s.count,
          poster: covers[s.film] ?? null,
        }))}
      />
    </Panel>
  )
}

function GroupStatsTiles({ stats }: { stats: GroupStats }) {
  const { tiles } = GROUP_STATS
  return (
    <div className="flex flex-col gap-sm">
      <div className="grid grid-cols-3 gap-sm">
        <StatTile
          value={stats.sessions}
          label={tiles.sessions(stats.sessions)}
        />
        <StatTile
          value={stats.withFeedback}
          label={tiles.told(stats.withFeedback)}
        />
        <StatTile
          value={stats.chosen.length}
          label={tiles.chosen(stats.chosen.length)}
        />
      </div>
      {stats.sessions > 0 && (
        <p className="text-meta text-ink-2">
          {tiles.redos(stats.versionsPerSession)}
        </p>
      )}
    </div>
  )
}

/** The Filmes escolhidos, each with the reactions and who pulled it. */
function Chosen({
  chosen,
  covers,
  name,
}: {
  chosen: readonly GroupChosenFilm[]
  covers: GroupStatsPage['covers']
  name: (slug: string) => string
}) {
  const copy = GROUP_STATS.chosen
  return (
    <Panel id="escolhidos" title={copy.title} lead={copy.lead}>
      {chosen.length === 0 ? (
        <p className="text-ink-2">{copy.none}</p>
      ) : (
        <ol aria-label={copy.caption} className="flex flex-col gap-md">
          {chosen.map((c) => (
            <li key={c.session} className="flex items-center gap-sm">
              <FilmCover
                small
                title={c.title ?? copy.untitled}
                poster={covers[c.film] ?? null}
                sizes="40px"
              />
              <div className="flex min-w-0 flex-col gap-2xs">
                <AppLink
                  href={sessionPath(c.session)}
                  className="font-medium text-ink text-pretty"
                >
                  {c.title ?? copy.untitled}
                </AppLink>
                <span className="text-meta text-ink-2">
                  {shortDate(c.date)}
                  {c.reactions.map((r) => (
                    <Fragment key={r.person}>
                      {' · '}
                      <ReactionOf name={capitalized(name(r.person))} said={r} />
                    </Fragment>
                  ))}
                </span>
                {c.pickedBy.length > 0 && (
                  <span className="text-meta text-ink-2">
                    {copy.pickedBy(c.pickedBy.map(name))}
                  </span>
                )}
              </div>
            </li>
          ))}
        </ol>
      )}
    </Panel>
  )
}

/** One's reaction to a Filme escolhido: "Bruno ★ 4", "Iara gostou". */
function ReactionOf({
  name,
  said,
}: {
  name: string
  said: GroupChosenFilm['reactions'][number]
}) {
  return said.rating === null ? (
    <>
      {name} {GROUP_STATS.chosen.reaction(said.reaction)}
    </>
  ) : (
    <NotaOf name={name} rating={said.rating} />
  )
}

function Counts({
  id,
  copy,
  counts,
}: {
  id: string
  copy: { title: string; caption: string }
  counts: GroupStats['moods']
}) {
  if (counts.length === 0) return null
  return (
    <Panel id={id} title={copy.title}>
      <BarList
        caption={copy.caption}
        items={counts.map((c) => ({ label: c.name, value: c.count }))}
      />
    </Panel>
  )
}

/** One label per point, without the year of the latest; a day with two
 * Sessions gets "· 2" on the second, so every row of the table is its own. */
const pointLabels = (dates: readonly string[]) => {
  const seen = new Map<string, number>()
  const latest = Number(dates.at(-1)?.slice(0, 4))
  return dates.map((date) => {
    const label = shortDate(date, latest)
    const n = (seen.get(label) ?? 0) + 1
    seen.set(label, n)
    return n === 1 ? label : `${label} · ${n}`
  })
}

function Satisfaction({
  points,
  members,
}: {
  points: GroupStats['satisfaction']
  members: readonly Member[]
}) {
  const copy = GROUP_STATS.satisfaction
  // No told Session with a reaction: no line to draw, no section (#1362).
  if (points.length === 0) return null
  return (
    <Panel id="satisfacao" title={copy.title} lead={copy.lead}>
      <LineChart
        caption={copy.caption}
        head={copy.head}
        labels={pointLabels(points.map((p) => p.date))}
        max={1}
        format={percent}
        ticks
        series={members.map((person) => ({
          person,
          values: points.map(
            (p) =>
              p.people.find((one) => one.person === person.slug)
                ?.satisfaction ?? null,
          ),
        }))}
      />
    </Panel>
  )
}

/** Each one's Aposta hit rate. */
function Bets({
  bets,
  members,
}: {
  bets: GroupStats['bets']
  members: readonly Member[]
}) {
  const copy = GROUP_STATS.bets
  // No Aposta with a result: nothing to say, no section (#1362).
  if (!bets.some((bet) => bet.rate !== null)) return null
  return (
    <Panel id="apostas" title={copy.title} lead={copy.lead}>
      <ul className="flex flex-col gap-sm">
        {members.map((person) => {
          const bet = bets.find((b) => b.person === person.slug)
          return (
            <li key={person.slug} className="flex items-center gap-sm">
              <Avatar person={person} />
              <span className="font-medium">{person.name}</span>
              <span className="text-meta text-ink-2 tabular-nums">
                {bet === undefined || bet.rate === null
                  ? copy.none
                  : copy.rate(bet.successes, bet.failures, bet.rate)}
              </span>
            </li>
          )
        })}
      </ul>
    </Panel>
  )
}

/** One row per pair (#2835): the two names at the left, how much their
 * Notas agree at the right. */
function Compatibility({
  pairs,
  members,
}: {
  pairs: GroupStats['compatibility']
  members: readonly Member[]
}) {
  const copy = GROUP_STATS.compatibility
  // A list where every pair reads "poucos filmes" says nothing (#1362).
  if (pairs.length === 0) return null
  const rows = members.flatMap((a, i) =>
    members.slice(i + 1).map((b) => ({
      names: capitalized(together([a.name, b.name])),
      pair: pairs.find(
        ({ people }) => people.includes(a.slug) && people.includes(b.slug),
      ),
    })),
  )
  return (
    <Panel id="compatibilidade" title={copy.title} lead={copy.lead}>
      <ul aria-label={copy.caption} className="flex flex-col">
        {rows.map(({ names, pair }) => (
          <li
            key={names}
            className="flex min-h-11 items-center justify-between gap-md py-2 not-first:border-t not-first:border-line"
          >
            <span className="min-w-0 wrap-anywhere text-body text-ink">
              {names}
            </span>
            <span className="shrink-0 text-meta text-ink-2 tabular-nums">
              {pair === undefined
                ? copy.few
                : copy.value(pair.agreement, pair.shared)}
            </span>
          </li>
        ))}
      </ul>
    </Panel>
  )
}

/** The links to the Retrospectivas on offer (#625), the latest first,
 * each a `ReviewLink`; nothing without one. On the group's page and the
 * Casa's. */
export function ReviewYears({
  years,
  pathOf,
}: {
  years: readonly number[]
  pathOf: (year: number) => string
}) {
  if (years.length === 0) return null
  return (
    <nav aria-label={GROUP_YEAR_IN_REVIEW.reviews}>
      <ul className="flex flex-wrap gap-x-md gap-y-xs">
        {years.map((year) => (
          <li key={year}>
            <ReviewLink year={year} href={pathOf(year)} />
          </li>
        ))}
      </ul>
    </nav>
  )
}

// The Retrospectiva of a Casa or a group (#625, map #586), at `/casas/<slug>/retrospectiva/<ano>` and
// `/estatisticas/retrospectiva/<ano>?p=a,b`: their year together, read top to bottom in the page's column: the
// numbers, the film they liked most, the one that divided them most, the Filmes escolhidos with each reaction, who
// Puxou a escolha, the Satisfação at the end of the year, the Apostas and the films most Trocado. Each Pessoa keeps
// one colour, by her order.

type GroupStatsCovers = GroupYearInReviewPage['covers']

/** Who the page is about, as its address says. */
type GroupReviewTarget =
  | { readonly household: string }
  | { readonly people: readonly string[] }

/** The Casa's name, when the review is a Casa's: the page's, else the
 * slug asked. */
function householdNameOf(
  target: GroupReviewTarget,
  page: GroupYearInReviewPage | GroupYearInReviewSoon | null,
) {
  if (!('household' in target)) return null
  if (page === null) return target.household
  const name = 'soon' in page ? page.household : page.review.household?.name
  return name ?? target.household
}

/** Share just the address. Membership is checked again when it opens. A
 * group's page has no Compartilhar on purpose (#2835): its address names
 * Pessoas, and whoever does not see all of them (#516) gets the 404. */
function HouseholdShare({ slug, year }: { slug: string; year: number }) {
  const hydrated = useHydrated()
  if (!hydrated) return null
  return (
    <div className="flex flex-col items-start gap-xs">
      <ShareButton
        url={window.location.origin + householdYearInReviewPath(slug, year)}
        title={'Retrospectiva de ' + year}
        text={'Retrospectiva de ' + year}
      />
      <p className="text-meta text-ink-2">
        Só quem tem acesso à Casa pode abrir o link.
      </p>
    </div>
  )
}

function GroupReviewBody({
  page,
  members,
  household,
  year,
}: {
  page: GroupYearInReviewPage | GroupYearInReviewSoon | null
  members: readonly Member[]
  household: string | null
  year: number
}) {
  const names = members.map((m) => m.name)
  if (page === null)
    return <GroupStatsAlert>{GROUP_YEAR_IN_REVIEW.unavailable}</GroupStatsAlert>
  if ('soon' in page)
    return (
      <ReviewSoon text={GROUP_YEAR_IN_REVIEW.soon(household, names, year)} />
    )
  if (page.review.sessions === 0)
    return (
      <p className="text-ink-2">
        {GROUP_YEAR_IN_REVIEW.empty(household, names, year)}
      </p>
    )
  return <Story review={page.review} covers={page.covers} members={members} />
}

export function GroupYearInReviewScreen({
  target,
  year,
  page,
}: {
  target: GroupReviewTarget
  year: number
  /** `soon` for a year not offered yet (#927); null when the engine cannot
   * run here. */
  page: GroupYearInReviewPage | GroupYearInReviewSoon | null
}) {
  const slugs = 'people' in target ? target.people : []
  const members = membersOf(
    page?.people ?? slugs.map((slug) => ({ slug, name: slug })),
  )
  const names = members.map((m) => m.name)
  const household = householdNameOf(target, page)
  return (
    <Screen
      title={GROUP_YEAR_IN_REVIEW.title(household, names, year)}
      lead={GROUP_YEAR_IN_REVIEW.lead(household, names, year)}
      back={{
        href:
          'household' in target
            ? householdPath(target.household) +
              '?ano=' +
              year +
              '#retrospectiva-' +
              year
            : groupStatsPath(slugs, year) + '#retrospectiva-' + year,
        label:
          household === null
            ? GROUP_YEAR_IN_REVIEW.backToGroup
            : GROUP_YEAR_IN_REVIEW.backToHousehold,
      }}
    >
      {'household' in target && page && 'review' in page && (
        <HouseholdShare slug={target.household} year={year} />
      )}
      <GroupReviewBody
        page={page}
        members={members}
        household={household}
        year={year}
      />
    </Screen>
  )
}

type StoryProps = {
  review: GroupYearInReview
  covers: GroupStatsCovers
  members: readonly Member[]
}

function Story({ review, covers, members }: StoryProps) {
  const name = nameIn(members)
  return (
    <div className={STORY}>
      <GroupYearInReviewTiles review={review} />
      {review.mostLiked && (
        <Panel id="mais-querido" title={GROUP_YEAR_IN_REVIEW.liked.title}>
          <Highlight
            choice={review.mostLiked}
            covers={covers}
            name={name}
            mean
          />
        </Panel>
      )}
      {review.mostDivided && (
        <Panel
          id="mais-dividiu"
          title={GROUP_YEAR_IN_REVIEW.divided.title}
          lead={GROUP_YEAR_IN_REVIEW.divided.lead}
        >
          <Highlight choice={review.mostDivided} covers={covers} name={name} />
        </Panel>
      )}
      <Chosen chosen={review.chosen} covers={covers} name={name} />
      {review.pickedBy.length > 0 && (
        <Panel
          id="puxou"
          title={GROUP_YEAR_IN_REVIEW.pickedBy.title}
          lead={GROUP_YEAR_IN_REVIEW.pickedBy.lead}
        >
          <BarList
            caption={GROUP_YEAR_IN_REVIEW.pickedBy.caption}
            items={review.pickedBy.map((p) => ({
              label: name(p.name),
              value: p.count,
            }))}
          />
        </Panel>
      )}
      {review.satisfaction && (
        <GroupYearInReviewSatisfaction
          point={review.satisfaction}
          members={members}
        />
      )}
      <Bets bets={review.bets} members={members} />
      <MostSwapped stats={review} covers={covers} name={name} yearly />
    </div>
  )
}

function GroupYearInReviewTiles({ review }: { review: GroupYearInReview }) {
  const { tiles } = GROUP_YEAR_IN_REVIEW
  return (
    <div className="grid grid-cols-3 gap-sm">
      <StatTile
        value={review.sessions}
        label={tiles.sessions(review.sessions)}
      />
      <StatTile
        value={review.withFeedback}
        label={tiles.told(review.withFeedback)}
      />
      <StatTile
        value={review.chosen.length}
        label={tiles.chosen(review.chosen.length)}
      />
    </div>
  )
}

/** The film they liked most, or the one that divided them most. */
function Highlight({
  choice,
  covers,
  name,
  mean = false,
}: {
  choice: GroupReviewChoice
  covers: GroupStatsCovers
  name: (slug: string) => string
  mean?: boolean
}) {
  const title = choice.title ?? GROUP_YEAR_IN_REVIEW.chosen.untitled
  return (
    <FilmLine film={{ filmId: choice.film, title }} covers={covers}>
      <AppLink
        href={sessionPath(choice.session)}
        className="wrap-anywhere text-body text-ink underline"
      >
        {title}
      </AppLink>
      <span className="text-meta text-ink-2 tabular-nums">
        {mean && (
          <>
            {GROUP_YEAR_IN_REVIEW.liked.mean}{' '}
            <Stars rating={choice.liking * 10} mean />
            {' · '}
          </>
        )}
        {choice.reactions.map((r) => (
          <Fragment key={r.person}>
            <ReactionOf name={name(r.person)} said={r} />
            {' · '}
          </Fragment>
        ))}
        {shortDate(choice.date)}
      </span>
    </FilmLine>
  )
}

function GroupYearInReviewSatisfaction({
  point,
  members,
}: {
  point: NonNullable<GroupYearInReview['satisfaction']>
  members: readonly Member[]
}) {
  const copy = GROUP_YEAR_IN_REVIEW.satisfaction
  return (
    <Panel id="satisfacao" title={copy.title} lead={copy.lead}>
      <ul className="flex flex-col gap-sm">
        {members.map((person) => (
          <li key={person.slug} className="flex items-center gap-sm">
            <Avatar person={person} />
            <span className="text-body tabular-nums">
              {copy.value(
                person.name,
                point.people.find((p) => p.person === person.slug)
                  ?.satisfaction ?? null,
              )}
            </span>
          </li>
        ))}
      </ul>
      {point.disagreement !== null && (
        <p className="text-meta text-ink-2">
          {copy.disagreement(point.disagreement)}
        </p>
      )}
    </Panel>
  )
}
