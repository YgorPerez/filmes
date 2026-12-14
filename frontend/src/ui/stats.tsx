import type {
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
} from '@filmes/engine'
import { capitalized, YOU } from './group-members'
import { AppLink } from './ds/button'
import { galleryHref, type GallerySearch } from '#/content/gallery-search'
import {
  titlePath,
  personPath,
  statsPath,
  yearInReviewPath,
  type StatsKind,
  importsPath,
} from '#/content/paths'
import {
  createContext,
  useContext,
  useState,
  type ReactNode,
  type ComponentProps,
} from 'react'
import { BarList, Bar } from './ds/bar-list'
import { ties } from './ds/bar-ties'
import { Icon } from './ds/icons'
import { Segmented } from './ds/segmented'
import { Panel } from './ds/panel'
import { CalendarHeat } from './ds/calendar-heat'
import { Columns, type ColumnItem } from './ds/columns'
import { StatTile } from './ds/stat-tile'
import { personColors } from '@filmes/engine/person-colors'
import { HistogramPair } from './ds/histogram-pair'
import { Screen } from './ds/screen'
import { Avatar } from './ds/avatar'
import { Alert, Meta } from './person-parts'
import { filmPath } from '#/content/releases-address'
import { FoldRow } from './ds/fold-row'
import { CHOSEN_CURRENT } from './ds/chosen'
import { formButtonClass, buttonClass } from './ds/button-class'
import type { StatsPage } from '#/platform/stats'
import { Histogram } from './ds/histogram'
import { useBack } from './came-from'
import { YOU_BACK } from './navigation'
import {
  oneDecimal,
  monthName,
  STATS,
  hasShows,
  YEAR_IN_REVIEW,
} from './stats-kinds'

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

const statsCount = (n: number) => n.toLocaleString('pt-BR')

const decimal = (value: number) => oneDecimal(value).toLocaleString('pt-BR')

const COMPARE = {
  /** "Bruno e Quim"; the Dono who looks first, as "Você" (#1096). */
  title: (a: string, b: string, viewer: 'a' | 'b' | null = null) =>
    viewer === 'a'
      ? `Você e ${b}`
      : viewer === 'b'
        ? `Você e ${a}`
        : `${a} e ${b}`,
  lead: (a: string, b: string, viewer: 'a' | 'b' | null = null) =>
    viewer === null
      ? `O gosto de ${a} ao lado do de ${b}, de todos os tempos: onde concordam, onde discordam e o que cada Pessoa mais vê.`
      : `O seu gosto ao lado do de ${viewer === 'a' ? b : a}, de todos os tempos: onde concordam, onde discordam e o que cada uma mais vê.`,
  /** Back to her page; to Meu gosto, by its name, for her own (#1233). */
  back: (name: string, own = false) => (own ? 'Meu gosto' : name),
  unavailable:
    'Não deu para ler a comparação agora. Tente de novo daqui a pouco.',
  tiles: {
    agreement: 'de acordo',
    /** Below the minimum of films both rated. */
    bothSeen: (n: number) =>
      n === 1 ? 'filme visto em comum' : 'filmes vistos em comum',
    shared: (n: number) =>
      n === 1 ? 'filme com nota em comum' : 'filmes com nota em comum',
    films: (n: number) => (n === 1 ? 'filme visto' : 'filmes vistos'),
    mean: 'média das Notas',
  },
  /** The agreement, 0 to 1, as a whole percentage. */
  percent: (value: number) => `${Math.round(value * 100)}%`,
  /** A mean on 1 to 10, "7,4". */
  mean: (value: number) => decimal(value),
  eachOne: 'Cada Pessoa',
  ratings: {
    title: 'Notas',
    /** "Você e Quim: …"; either may be "você" (#1233). */
    caption: (a: string, b: string) =>
      `${capitalized(a)} e ${b}: a parte das Notas de cada um em cada valor, de 1 a 10`,
    lead: 'A parte das Notas de cada Pessoa em cada valor, de 1 a 10.',
    none: 'Ninguém aqui deu Nota ainda.',
  },
  bothLoved: {
    title: 'Adorados em comum',
    lead: 'Filmes a que cada Pessoa deu uma das notas mais altas que costuma dar.',
    none: 'Ainda nenhum filme com nota alta em comum.',
  },
  disagreements: {
    title: 'Onde mais discordam',
    lead: 'Cada nota lida na escala de quem a deu.',
    none: (minShared: number) =>
      `Aparece a partir de ${statsCount(minShared)} filmes com nota em comum.`,
  },
  film: (title: string, year: number | null) =>
    year === null ? title : `${title} (${year})`,
  /** Each one's Nota, 1 to 10: "Bruno 9 · Quim 10", "Você 9 · Quim 10". */
  ratingsOf: (a: string, mine: number, b: string, theirs: number) =>
    `${capitalized(a)} ${mine} · ${capitalized(b)} ${theirs}`,
  sections: [
    { id: 'generos', part: 'genres', title: 'Gêneros' },
    { id: 'decadas', part: 'decades', title: 'Décadas' },
    { id: 'diretores', part: 'directors', title: 'Diretores' },
  ],
  /** The paired sections share one scale (#1233). */
  shareLead: 'A parte dos filmes vistos de cada um, na mesma escala.',
  /** A section's list of both, for a screen reader. */
  caption: (title: string) => `${title} dos dois`,
  /** Her share of her films: "42%", "menos de 1%". */
  share: (value: number) =>
    value > 0 && value < 0.005 ? '<1%' : `${Math.round(value * 100)}%`,
  /** A genre or director outside her most watched, for a screen reader. */
  outside: 'fora dos mais vistos',
  /** A decade without her films, for a screen reader. */
  noFilm: 'nenhum filme',
  /** The one mark of an empty cell, wherever the page has one (#1455). */
  emptyMark: '–',
  /** An empty list as one line (#1455): "Onde mais discordam: aparece a
   * partir de 10 filmes com nota em comum." */
  emptyLine: (title: string, none: string) =>
    `${title}: ${none.charAt(0).toLowerCase()}${none.slice(1)}`,
} as const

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

// The calendar of the Estatísticas (#621): the longest streak of weeks,
// the days with 2 or more films, Reprises against first viewings and, in a
// year, the films released in it; then the films per day (a year's heat),
// per month (per year of all time) and per weekday. No chart per week: 52
// numbered columns said less than the day heat above them (#1428).
// Without an Assistida with a date, there is nothing to draw.
// Each bar above 0 is a link to the films behind it (#1724): a `#part` of
// the page, whose block the CSS `:target` shows under the charts, so it
// works without JavaScript; "Fechar" goes back to the calendar.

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
              className="self-start py-2 text-control-s text-brand-ink"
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

// The taste comparison of two Pessoas (#622, map #586), at
// `/pessoas/<a>/comparar/<b>`, from a row of her Compatibilidade: the
// tiles of both, their Notas side by side, the films both rated high and
// the ones they disagree on most, and each one's genres, decades and
// directors in two columns, each in her colour with her initial. Each list
// shows its first five and "Ver todos" for the rest (#1289).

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
                value={COMPARE.mean(shown.side.ratings.mean)}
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
            parts={[COMPARE.ratingsOf(mine, film.mine, theirs, film.theirs)]}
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

// Her Notas against IMDb's (#621): the mean difference, the share above,
// and two strips, the films she rated most above IMDb and most below,
// each its first five and the rest folded (#1362).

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
          className="flex items-baseline justify-between gap-sm border-b border-rule pb-xs"
        >
          <AppLink
            href={filmPath(film.film)}
            className="min-w-0 wrap-anywhere text-body text-ink underline"
          >
            {filmName(film)}
          </AppLink>
          <span className="shrink-0 text-meta text-ink-2 tabular-nums">
            {STATS.crowd.row(film.rating, film.imdb, film.difference)}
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

// The progress of the Estatísticas (#621), Letterboxd's "n de N": each
// curated list and the top rated, the winners of each prize, the Séries de
// filmes she completed or almost did, her watchlist, and her Listas and
// those of whom she follows (#631). Her Perfil (#627) leaves out the
// watchlist and the Listas. A row she saw none of says nothing and is left
// out; each group shows its first five and folds the rest (#1362).
// "Ver na Galeria" asks Explorar for the films she has not seen, and
// Explorar reads that of whoever is logged in: on someone else's page the
// link keeps only the list, and her watchlist has none.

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

// The year tabs of the Estatísticas (#621): "Tudo", then each year she has
// an Assistida in, the latest first. Each tab is a link (`?ano=2025`), so
// switching works without JavaScript. A year with her Retrospectiva on
// offer (#624) leads to it under the tabs; in the app every year tab does,
// since the Retrospectiva of a year not offered yet says when it opens, and
// "Tudo" leads to the latest one on offer (#927). The kind switch (#629)
// sits above them. On her Perfil (#627) the links are the public ones. With
// the JavaScript, the router opens a tab in place, read ahead when the
// finger goes down on it (`data-route`, #1041).

/** Where a tab and a Retrospectiva lead. */
export interface StatsLinks {
  readonly stats: (slug: string, year: number | null, kind: StatsKind) => string
  readonly review: (slug: string, year: number, kind: StatsKind) => string
  /** The Retrospectiva page tells a year not offered yet too (#927), so
   * every year tab leads to it. */
  readonly anyYear?: boolean
}

// The year shown is her choice: the chosen look (#1283).
const TAB = formButtonClass({ variant: 'option', className: CHOSEN_CURRENT })

const KINDS: ReadonlyArray<StatsKind> = ['films', 'shows', 'all']

/** One kind in the track: the segmented control's look (`ds/segmented`),
 * as links, since each one is a page (#1239). */
const KIND =
  'flex min-h-10 flex-1 items-center justify-center rounded-sm px-3 text-control-s text-fg-2 transition-colors duration-(--duration-state) hover:text-fg aria-[current=page]:bg-lifted aria-[current=page]:font-bold aria-[current=page]:text-fg'

/** "Filmes / Séries / Tudo" (#629): what the page counts, each a link
 * (`?tipo=series`), so it works without JavaScript. */
export function StatsKindTabs({
  current,
  href,
}: {
  current: StatsKind
  href: (kind: StatsKind) => string
}) {
  return (
    <nav
      aria-label={STATS.kinds.label}
      className="inline-flex w-full max-w-sm rounded-md bg-sunken p-1 font-ui"
    >
      {KINDS.map((kind) => (
        <AppLink
          key={kind}
          href={href(kind)}
          data-route
          aria-current={kind === current ? 'page' : undefined}
          className={KIND}
        >
          {STATS.kinds[kind]}
        </AppLink>
      ))}
    </nav>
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

export function StatsYearTabs({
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
  if (years.length === 0) return null
  const tabs = [null, ...years.toReversed()]
  const review = reviewOf(current, reviewYears, links)
  return (
    <div className="flex flex-col items-start gap-md">
      <nav aria-label={STATS.tabs.label} className="flex flex-wrap gap-sm">
        {tabs.map((year) => (
          <AppLink
            key={year ?? 'all'}
            href={links.stats(slug, year, kind)}
            data-route
            aria-current={year === current ? 'page' : undefined}
            className={TAB}
          >
            {year ?? STATS.tabs.all}
          </AppLink>
        ))}
      </nav>
      {review !== null && (
        <AppLink
          href={links.review(slug, review, kind)}
          className={formButtonClass({ variant: 'link' })}
        >
          {YEAR_IN_REVIEW.link.year(review)} →
        </AppLink>
      )}
    </div>
  )
}

// A Pessoa's Estatísticas (#620, map #586), at `/pessoas/<slug>/estatisticas`:
// the year tabs (#621), the tiles (films, hours, directors, countries) and
// the progress on the lists right under them (#1455), the calendar, how
// her Notas spread and stand against IMDb's, the decades, each ranking
// under the page's one "Mais vistos / Maior nota" (#1289), the crew's in
// one card (#1455), and the films she saw more than once. A section the page does not know is
// skipped, so the engine can add one before the page shows it. Above the
// year tabs, "Filmes / Séries / Tudo" (#629) picks what it counts, once
// she has a Série de TV.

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
export function PeriodTabs({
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
export function StatsBody(props: Parameters<typeof KindBody>[0]) {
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
    <div className="grid grid-cols-3 gap-sm">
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
