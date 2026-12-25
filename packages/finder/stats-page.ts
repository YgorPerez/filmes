import type { StatsKind } from './stats-kind.ts'
import { MONTH_NAMES, shortDate } from './dates.ts'
import {
  HALVES,
  meanStarsLabel,
  starsAmount,
  starsLabel,
  starsText,
} from './stars.ts'
import {
  fewestRated,
  listsOf,
  STATS_LISTS,
  STATS_NOUNS,
  type StatsTab,
} from './stats-lists.ts'
import {
  trendOf,
  undatedLead,
  type StatsTrend,
  type StatsTrendValue,
} from './stats-trend.ts'
import { seenStamp } from './title-card.ts'
import { capitalized, plural } from './words.ts'

// The page of Estatísticas, once for the site, the phone and the TV (#3193, spec #3166, D26): what it counts, its
// sections in order, their words, what each value is called and which part of a chart opens chosen. Each client only
// draws it. A `key` is what the engine's `statsTitles` takes in `of`: whatever has one can be chosen, and its titles
// show under it.

export const STATS_KINDS: ReadonlyArray<{
  readonly kind: StatsKind
  readonly label: string
}> = [
  { kind: 'all', label: 'Tudo' },
  { kind: 'films', label: 'Filmes' },
  { kind: 'shows', label: 'Séries' },
  { kind: 'anime', label: 'Anime' },
]

/** How many posters stand in a row before "Ver todos". */
export const STATS_ROW = 12

export const STATS_PAGE = {
  kinds: 'O que contar',
  years: 'Período',
  people: 'Pessoas',
  compare: 'Selecione as Pessoas para comparar',
  always: 'Sempre',
  time: 'na frente da tela',
  all: 'Ver todos',
  /** The whole list behind a value, for a screen reader. */
  allOf: (caption: string) => `Ver todos: ${caption}`,
  close: 'Fechar',
  /** The switch over the calendar's charts. */
  views: 'Ver por',
  counts: 'Em números',
  facts: 'No calendário',
  everything: 'Tudo o que foi visto',
  previousMonth: 'Mês anterior',
  nextMonth: 'Próximo mês',
  outside: 'Fora do Catálogo',
  pages: {
    more: 'Mais títulos',
    loading: 'Trazendo mais títulos…',
    failed: 'Não deu para trazer os títulos.',
    retry: 'Tentar de novo',
  },
} as const

/** The engine's `StatsValues`, as this page reads it. */
export interface StatsValues {
  readonly minutes: number
  readonly withoutDuration: number
  readonly titles: number
  /** Titles seen without a day only, in no part of the calendar. */
  readonly undated: number
  /** Episodes without a day of the other Séries; absent from an older server. */
  readonly undatedEpisodes?: number | undefined
  readonly numbers: ReadonlyArray<{
    readonly key: string
    readonly value: number
    readonly titles: number
  }>
  readonly months: ReadonlyArray<StatsValueBar>
  readonly years: ReadonlyArray<StatsValueBar>
  readonly weekdays: ReadonlyArray<StatsValueBar>
  readonly days: ReadonlyArray<StatsValueBar>
  /** Each month of the period; absent from an older server. */
  readonly trend?: ReadonlyArray<StatsTrendValue> | undefined
  readonly streak: {
    readonly weeks: number
    readonly start: string
    readonly end: string
  } | null
  readonly ratings: {
    readonly count: number
    readonly mean: number | null
    readonly bars: ReadonlyArray<StatsValueBar>
  }
  readonly decades: ReadonlyArray<
    StatsValueBar & { readonly rated: number; readonly mean: number | null }
  >
  /** The Notas an entry or a decade needs for a mean of its own; absent
   * from an older server. */
  readonly fewestRated?: number
  /** Her Notas against IMDb's: `crowd:-4` to `crowd:4`, in points of 10. */
  readonly crowd: {
    readonly count: number
    readonly mean: number | null
    readonly shareAbove: number | null
    readonly bars: ReadonlyArray<StatsValueBar>
  }
  /** The lists of who and what appears most with something in them. */
  readonly lists: ReadonlyArray<string>
}

interface StatsValueBar {
  readonly key: string
  readonly titles: number
  readonly viewings: number
  readonly episodes: number
}

/** Whose page it is and what it counts. */
export interface StatsScope {
  readonly own: boolean
  readonly name: string
  readonly kind: StatsKind
  readonly year: number | null
}

/** A number with its titles: "96" over "diretores". */
export interface StatsCount {
  readonly key: string
  readonly value: string
  readonly label: string
  /** Only the number: no titles behind it. */
  readonly still?: boolean
  /** Over its titles, and its accessible name. */
  readonly caption: string
  /** More about it, under the caption. */
  readonly detail: string | null
}

/** One of the Pessoas of a page about several (#3196). */
export interface StatsPerson {
  /** Her slug. */
  readonly key: string
  readonly name: string
  /** Hers everywhere, from 1. */
  readonly color: number
  readonly initial: string
}

/** The titles behind a value, by their key, and the name over them. */
export interface StatsBehind {
  readonly of: string
  readonly caption: string
}

/** A bar, or a day of the calendar. */
export interface StatsBar {
  readonly key: string
  /** Under the bar: "N", "2024", "4,5". */
  readonly label: string
  /** Its height. */
  readonly value: number
  /** "Novembro: 21 títulos": over its titles, and its accessible name. */
  readonly caption: string
  /** The Vezes and episodes, where they say more than the titles. */
  readonly detail: string | null
  /** Each Pessoa's part of it, in the order of the view's `people`; null
   * without one. */
  readonly parts?: ReadonlyArray<{
    readonly value: number | null
    readonly said: string
  }>
  /** The titles of each, where the bar's own key has none. */
  readonly behind?: ReadonlyArray<StatsBehind>
}

/** One way to look at a chart, with the part it opens on. */
export interface StatsView {
  readonly id:
    | 'months'
    | 'years'
    | 'weekdays'
    | 'days'
    | 'ratings'
    | 'decades'
    | 'rated-decades'
    | 'crowd'
    | 'sessions'
    | 'shares'
  readonly label: string
  /** Whose bars stand side by side; absent where each is one bar. */
  readonly people?: ReadonlyArray<StatsPerson>
  readonly bars: ReadonlyArray<StatsBar>
  readonly chosen: string
  /** The same values as a table, for a screen reader. */
  readonly head: ReadonlyArray<string>
  readonly rows: ReadonlyArray<readonly [string, ...(number | string)[]]>
  /** What a bar as tall as the chart is worth; the tallest when absent. */
  readonly max?: number
}

export interface StatsChart {
  readonly title: string
  readonly lead: string | null
  /** The first is the one it opens on. */
  readonly views: readonly [StatsView, ...StatsView[]]
}

/** The page, from the top. A part with nothing to say is empty. */
export interface StatsPage {
  /** Behind it, everything she saw (`total`). */
  readonly time: {
    readonly value: string
    readonly label: string
    readonly note: string | null
  }
  readonly counts: ReadonlyArray<StatsCount>
  readonly calendar: StatsChart | null
  /** The numbers the calendar gives, after it. */
  readonly facts: ReadonlyArray<StatsCount>
  readonly ratings: StatsChart | null
  /** Null in a period of one month, or with nothing on a day. */
  readonly trend: StatsTrend | null
  /** Who appears most: the first is the one it opens on. */
  readonly who: ReadonlyArray<StatsTab>
  /** The genres and the rest; `decades` is one of the charts below. */
  readonly what: ReadonlyArray<StatsTab>
  readonly decades: {
    readonly watched: StatsView
    /** By her mean Nota; null without a decade with enough. */
    readonly rated: StatsView | null
  } | null
  readonly crowd: StatsChart | null
  /** The numbers of `crowd`, after it. */
  readonly sides: ReadonlyArray<StatsCount>
  /** The films she saw again and her Séries, each a row of posters. */
  readonly most: ReadonlyArray<StatsCount>
}

type Words = readonly [one: string, many: string]

const ONE_TITLE: ReadonlySet<string> = new Set([
  'films',
  'shows',
  'started',
  'finished',
  'released',
  'earlier',
  'above',
  'below',
])

const wordsOf = (key: string, year: number | null): Words => {
  const words: Readonly<Record<string, Words>> = {
    films: ['filme', 'filmes'],
    shows: ['série', 'séries'],
    episodes: ['episódio', 'episódios'],
    directors: ['diretor', 'diretores'],
    creators: ['criador', 'criadores'],
    countries: ['país', 'países'],
    started: ['série começada', 'séries começadas'],
    finished: ['série terminada', 'séries terminadas'],
    streak: ['semana seguida', 'semanas seguidas'],
    busy: ['dia com 2 ou mais', 'dias com 2 ou mais'],
    first: ['primeira vez', 'primeiras vezes'],
    repeats: ['Reprise', 'Reprises'],
    released: [`lançado em ${year}`, `lançados em ${year}`],
    earlier: ['lançado antes', 'lançados antes'],
    above: ['acima do IMDb', 'acima do IMDb'],
    below: ['abaixo do IMDb', 'abaixo do IMDb'],
  }
  return words[key] ?? ['', '']
}

/** The numbers under the time; the others go after the calendar. */
const COUNTS: Readonly<Record<StatsKind, ReadonlyArray<string>>> = {
  all: ['films', 'shows', 'directors', 'countries'],
  films: ['films', 'directors', 'countries'],
  shows: ['shows', 'episodes', 'creators', 'countries'],
  anime: ['films', 'shows', 'episodes', 'countries'],
}

const FACTS = [
  'streak',
  'busy',
  'episodes',
  'started',
  'finished',
  'first',
  'repeats',
  'released',
  'earlier',
]

const timeOf = (minutes: number) =>
  minutes > 0 && minutes < 60
    ? `${minutes} min`
    : `${Math.round(minutes / 60).toLocaleString('pt-BR')} h`

const countsOf = (
  { numbers, streak }: StatsValues,
  { kind, year }: StatsScope,
  keys: ReadonlyArray<string>,
): ReadonlyArray<StatsCount> =>
  keys.flatMap((key) => {
    const found = numbers.find((number) => number.key === key)
    if (found === undefined) return []
    const words = wordsOf(key, year)
    const said = plural(found.value, ...words)
    return {
      key,
      value: found.value.toLocaleString('pt-BR'),
      label: found.value === 1 ? words[0] : words[1],
      caption: ONE_TITLE.has(key)
        ? said
        : `${said}: ${plural(found.titles, ...STATS_NOUNS[kind])}`,
      detail:
        key === 'streak' && streak !== null
          ? `De ${shortDate(streak.start)} a ${shortDate(streak.end)}`
          : null,
    }
  })

const WEEKDAYS = [
  ['seg', 'Segunda'],
  ['ter', 'Terça'],
  ['qua', 'Quarta'],
  ['qui', 'Quinta'],
  ['sex', 'Sexta'],
  ['sáb', 'Sábado'],
  ['dom', 'Domingo'],
] as const

/** A difference from IMDb's of `n` points, in stars. */
const crowdNames = (n: number): readonly [string, string] => {
  if (n === 0) return ['0', 'Quase a nota do IMDb']
  const more = Math.abs(n) === 4 ? ' ou mais' : ''
  const side = n > 0 ? 'acima' : 'abaixo'
  return [
    `${n > 0 ? '+' : '−'}${starsText(Math.abs(n))}`,
    `${capitalized(starsAmount(Math.abs(n)))}${more} ${side} do IMDb`,
  ]
}

/** Under a bar, and in a sentence. */
export const namesOf = (
  key: string,
): readonly [short: string, long: string] => {
  const [kind = '', value = ''] = key.split(':')
  const n = Number(value)
  if (kind === 'month') {
    const name = capitalized(MONTH_NAMES[n - 1] ?? value)
    return [name.charAt(0), name]
  }
  if (kind === 'weekday') return WEEKDAYS[n - 1] ?? [value, value]
  if (kind === 'decade') return [value, `Anos ${value}`]
  if (kind === 'crowd') return crowdNames(n)
  if (kind === 'rating') return [starsText(n), starsAmount(n)]
  if (kind === 'day') {
    const day = Number(value.slice(8, 10))
    const month = MONTH_NAMES[Number(value.slice(5, 7)) - 1] ?? ''
    return [String(day), `${day} de ${month}`]
  }
  return [value, value]
}

/** The first letters of the week, Monday first. */
export const WEEK = ['S', 'T', 'Q', 'Q', 'S', 'S', 'D'] as const

/** The days of the month of `YYYY-MM`, by the keys of their bars, and how many of the week come before its first,
 * Monday first. */
export const monthDays = (month: string) => {
  const [year = 0, number = 1] = month.split('-').map(Number)
  const first = new Date(Date.UTC(year, number - 1, 1)).getUTCDay()
  return {
    days: Array.from(
      { length: new Date(Date.UTC(year, number, 0)).getUTCDate() },
      (_, i) => `day:${month}-${String(i + 1).padStart(2, '0')}`,
    ),
    before: (first + 6) % 7,
    name: MONTH_NAMES[number - 1] ?? month,
  }
}

/** The month `step` after `YYYY-MM`, in the same year; null past its ends. */
export const turnedMonth = (month: string, step: 1 | -1) => {
  const to = Number(month.slice(5)) + step
  return to < 1 || to > 12
    ? null
    : `${month.slice(0, 5)}${String(to).padStart(2, '0')}`
}

/** "25 vezes e 40 episódios", where she saw a title more than once. */
const detailOf = ({ titles, viewings, episodes }: StatsValueBar) =>
  viewings + episodes <= titles
    ? null
    : [
        viewings > 0 && plural(viewings, 'vez', 'vezes'),
        episodes > 0 && plural(episodes, 'episódio', 'episódios'),
      ]
        .filter(Boolean)
        .join(' e ')

const EPISODES: Words = ['episódio', 'episódios']

const CALENDAR: ReadonlySet<StatsView['id']> = new Set<StatsView['id']>([
  'months',
  'years',
  'weekdays',
  'days',
])

const viewOf = (
  view: Pick<StatsView, 'id' | 'label'>,
  period: string,
  bars: ReadonlyArray<StatsValueBar>,
  kind: StatsKind,
): StatsView => {
  // A Série alone says little of a month: its bars are of episodes.
  const calendar = CALENDAR.has(view.id)
  const byEpisode = kind === 'shows' && calendar
  const noun = STATS_NOUNS[kind]
  const drawn = bars.map((bar): StatsBar => {
    const [label, name] = namesOf(bar.key)
    const titles = plural(bar.titles, ...noun)
    return {
      key: bar.key,
      label,
      value: byEpisode ? bar.episodes : bar.titles,
      caption: byEpisode
        ? `${name}: ${plural(bar.episodes, ...EPISODES)}, ${titles}`
        : `${name}: ${titles}`,
      detail: byEpisode || !calendar ? null : detailOf(bar),
    }
  })
  const top =
    view.id === 'ratings' ? 1 : Math.max(...drawn.map((bar) => bar.value))
  const units = byEpisode ? [EPISODES[1], noun[1]] : [noun[1]]
  return {
    ...view,
    bars: drawn,
    // The latest of the tallest; of the Notas, the highest she gave.
    chosen: [...drawn].reverse().find((bar) => bar.value >= top)?.key ?? '',
    head: [period, ...units.map(capitalized)],
    rows: bars.map((bar) => [
      namesOf(bar.key)[1],
      ...(byEpisode ? [bar.episodes] : []),
      bar.titles,
    ]),
  }
}

export const calendarOf = (
  values: Pick<
    StatsValues,
    'months' | 'years' | 'weekdays' | 'days' | 'undated' | 'undatedEpisodes'
  >,
  { own, name, kind, year }: StatsScope,
): StatsChart | null => {
  if (values.months.length === 0) return null
  const middle =
    year === null
      ? values.years.length > 1
        ? [viewOf({ id: 'years', label: 'Anos' }, 'Ano', values.years, kind)]
        : []
      : // A Perfil without the Diário has the months alone.
        values.days.length > 0
        ? [viewOf({ id: 'days', label: 'Dias' }, 'Dia', values.days, kind)]
        : []
  const week =
    values.weekdays.length > 0
      ? [
          viewOf(
            { id: 'weekdays', label: 'Semana' },
            'Dia da semana',
            values.weekdays,
            kind,
          ),
        ]
      : []
  return {
    title: `Quando ${own ? 'você' : name} assistiu`,
    lead: undatedLead(values, kind, 'do calendário'),
    views: [
      viewOf({ id: 'months', label: 'Meses' }, 'Mês', values.months, kind),
      ...middle,
      ...week,
    ],
  }
}

/** What a bar's titles are read by: hers, or each Pessoa's. */
export const behindBar = (bar: StatsBar): ReadonlyArray<StatsBehind> =>
  bar.behind ?? [{ of: bar.key, caption: bar.caption }]

/** What a bar is, without its value: "Novembro". */
export const nameOfBar = ({ caption }: StatsBar) =>
  caption.slice(0, caption.indexOf(': '))

/** A bar nobody can choose: nothing in it. */
export const isEmptyBar = ({ value, parts }: StatsBar) =>
  parts === undefined ? value === 0 : parts.every((part) => part.value === null)

const ratingsOf = (
  { ratings }: StatsValues,
  { own, name, kind }: StatsScope,
): StatsChart | null => {
  if (ratings.mean === null) return null
  const label = own ? 'Suas notas' : `Notas de ${name}`
  // A Nota without titles keeps its place on the scale.
  const bars = HALVES.map(
    (n) =>
      ratings.bars.find((bar) => bar.key === `rating:${n}`) ?? {
        key: `rating:${n}`,
        titles: 0,
        viewings: 0,
        episodes: 0,
      },
  )
  return {
    title: label,
    lead: `${plural(ratings.count, 'nota', 'notas')}, média ${meanStarsLabel(ratings.mean)}`,
    views: [viewOf({ id: 'ratings', label }, 'Nota', bars, kind)],
  }
}

/** The bar furthest from her usual agreement with IMDb, above on a tie. */
const furthest = (bars: ReadonlyArray<StatsValueBar>) => {
  const far = ({ key }: StatsValueBar) => {
    const n = Number(key.slice(6))
    return Math.abs(n) + (n > 0 ? 0.5 : 0)
  }
  return (
    bars.filter((bar) => bar.titles > 0).sort((a, b) => far(b) - far(a))[0]
      ?.key ?? ''
  )
}

/** "Você dá em média 0,5 estrela a mais que o IMDb; ..." (#1428). */
const crowdLead = (
  { own, name, kind }: StatsScope,
  mean: number,
  shareAbove: number,
) => {
  const amount = starsAmount(Math.abs(mean))
  const gives =
    amount === starsAmount(0)
      ? 'a mesma nota que o IMDb'
      : `${amount} a ${mean > 0 ? 'mais' : 'menos'} que o IMDb`
  const share = `${Math.round(shareAbove * 100)}% ${kind === 'shows' ? 'das' : 'dos'} ${STATS_NOUNS[kind][1]}`
  return `${own ? 'Você' : name} dá em média ${gives}; em ${share}, ${own ? 'a sua nota' : `a nota de ${name}`} é maior. Um 8 do IMDb conta como 4 estrelas.`
}

const crowdOf = (
  { crowd }: StatsValues,
  scope: StatsScope,
): StatsChart | null => {
  if (crowd.mean === null || crowd.shareAbove === null) return null
  const view = { id: 'crowd', label: 'Contra o IMDb' } as const
  return {
    title: view.label,
    lead: crowdLead(scope, crowd.mean, crowd.shareAbove),
    views: [
      {
        ...viewOf(view, 'Diferença', crowd.bars, scope.kind),
        chosen: furthest(crowd.bars),
      },
    ],
  }
}

const decadesOf = (
  values: StatsValues,
  { kind }: StatsScope,
): StatsPage['decades'] => {
  const { decades } = values
  const fewest = fewestRated(values)
  if (decades.length === 0) return null
  const watched = viewOf(
    { id: 'decades', label: STATS_LISTS.decades },
    'Década',
    decades,
    kind,
  )
  const means = decades.map(({ rated, mean }) =>
    rated >= fewest && mean !== null ? mean : 0,
  )
  const best = Math.max(...means)
  return {
    watched,
    rated:
      best === 0
        ? null
        : {
            ...watched,
            id: 'rated-decades',
            bars: watched.bars.map((bar, i) => ({
              ...bar,
              value: Math.round((means[i] ?? 0) * 5) / 10,
              caption:
                means[i] === 0
                  ? bar.caption
                  : `${bar.caption}, média ${meanStarsLabel(means[i] ?? 0)}`,
            })),
            max: 5,
            chosen: decades[means.lastIndexOf(best)]?.key ?? '',
            head: ['Década', 'Média em estrelas'],
            rows: decades.flatMap(({ key }, i) =>
              means[i] === 0
                ? []
                : [
                    [
                      namesOf(key)[1],
                      Math.round((means[i] ?? 0) * 5) / 10,
                    ] as const,
                  ],
            ),
          },
  }
}

/** The films she saw again and her Séries by episode. */
const mostOf = (
  { numbers }: StatsValues,
  { kind }: StatsScope,
): ReadonlyArray<StatsCount> =>
  (
    [
      [
        'mostFilms',
        kind === 'anime' ? 'Animes vistos de novo' : 'Filmes mais vistos',
      ],
      ['mostShows', 'Séries mais vistas'],
    ] as const
  ).flatMap(([key, caption]) => {
    const found = numbers.find((number) => number.key === key)
    if (found === undefined) return []
    const value = found.value.toLocaleString('pt-BR')
    return [{ key, value, label: caption, caption, detail: null }]
  })

/** What the page shows of her `values`. */
export const statsPage = (
  values: StatsValues,
  scope: StatsScope,
): StatsPage => {
  const { withoutDuration: unknown } = values
  const once: Words = scope.kind === 'shows' ? EPISODES : ['vez', 'vezes']
  const counts = COUNTS[scope.kind]
  return {
    time: {
      value: timeOf(values.minutes),
      label: STATS_PAGE.time,
      note:
        unknown === 0
          ? null
          : `${plural(unknown, ...once)} sem duração conhecida ${unknown === 1 ? 'fica' : 'ficam'} fora das horas.`,
    },
    counts: countsOf(values, scope, counts),
    calendar: calendarOf(values, scope),
    facts: countsOf(
      values,
      scope,
      FACTS.filter((key) => !counts.includes(key)),
    ),
    ratings: ratingsOf(values, scope),
    trend: trendOf(values, scope),
    ...listsOf(values.lists, values.decades.length > 0),
    decades: decadesOf(values, scope),
    crowd: crowdOf(values, scope),
    sides: countsOf(values, scope, ['above', 'below']),
    most: mostOf(values, scope),
  }
}

/** A section under the numbers, with the id it has on the page. */
export type StatsSection =
  | {
      readonly section: 'chart'
      readonly id: string
      readonly chart: StatsChart
      /** The numbers it gives, after it, and their name. */
      readonly label: string
      readonly counts: ReadonlyArray<StatsCount>
    }
  /** The line of each month. */
  | {
      readonly section: 'trend'
      readonly id: string
      readonly trend: StatsTrend
    }
  /** Who and what appears most, under one switch. */
  | { readonly section: 'rankings'; readonly id: string }
  | { readonly section: 'most'; readonly id: string }
  /** Says for itself whether she has any: its lists are read apart. */
  | { readonly section: 'progress'; readonly id: string }

/** The sections of the Estatísticas in their order, the ones with nothing
 * to say left out: the page's own, and a year's Retrospectiva's (#3322). */
export const statsSections = ({
  calendar,
  facts,
  ratings,
  trend,
  who,
  what,
  crowd,
  sides,
  most,
}: StatsPage): ReadonlyArray<StatsSection> => {
  const chart = (
    id: string,
    shown: StatsChart | null,
    label = '',
    counts: ReadonlyArray<StatsCount> = [],
  ): StatsSection[] =>
    shown ? [{ section: 'chart', id, chart: shown, label, counts }] : []
  return [
    ...chart('calendario', calendar, STATS_PAGE.facts, facts),
    ...chart('notas', ratings),
    ...(trend ? [{ section: 'trend', id: 'mes-a-mes', trend } as const] : []),
    ...(who.length + what.length > 0
      ? [{ section: 'rankings', id: 'listas' } as const]
      : []),
    ...chart('imdb', crowd, crowd?.title, sides),
    ...(most.length > 0
      ? [{ section: 'most', id: 'mais-vistos' } as const]
      : []),
    { section: 'progress', id: 'progresso' },
  ]
}

/** A title behind a value, to a screen reader: its name, her Nota, the day and what stands `under` its poster. */
export const posterName = (
  title: {
    readonly title: string | null
    readonly rating: number | null
    readonly day: string | null
    readonly under?: ReadonlyArray<string>
    readonly said?: ReadonlyArray<{
      readonly person: { readonly name: string }
      readonly rating: number | null
      readonly words: string | null
    }>
  },
  under: ReadonlyArray<string>,
) =>
  [
    title.title ?? STATS_PAGE.outside,
    title.rating === null ? null : seenStamp(title.rating),
    // One with lines of its own has the day among them.
    title.day === null || title.under ? null : shortDate(title.day),
    ...under,
    ...(title.said ?? []).map(
      ({ person, rating, words }) =>
        `${person.name} ${rating === null ? words : starsLabel(rating)}`,
    ),
  ]
    .filter((part) => part !== null)
    .join(', ')

/** One title of a list, where the same film may be twice: a Reprise, or
 * chosen in two Sessões. */
export const posterKey = (title: {
  readonly id: string
  readonly day: string | null
  readonly session?: string
}) => `${title.id} ${title.session ?? title.day ?? ''}`

/** What the page says when there is nothing to count. */
export const nothingSeen = ({ own, name, kind, year }: StatsScope) => {
  const who = own ? 'Você' : name
  const none = `${kind === 'shows' ? 'nenhuma' : 'nenhum'} ${STATS_NOUNS[kind][0]}`
  return year === null
    ? `${who} ainda não tem ${none} no Diário.`
    : `${who} não tem ${none} com data em ${year}.`
}

/** The values whose titles the page shows as it opens: everything, behind
 * the time, the chosen part of each chart, and what she saw most. */
export const openingValues = ({ calendar, ratings, crowd, most }: StatsPage) =>
  [
    'total',
    calendar?.views[0].chosen,
    ratings?.views[0].chosen,
    crowd?.views[0].chosen,
    ...most.map(({ key }) => key),
  ].filter((key): key is string => key !== undefined && key !== '')

/** The lists the page shows as it opens, the most seen first: the first of
 * who and of what, and her progress. */
export const openingLists = ({ who, what }: StatsPage) =>
  [who[0]?.id, what[0]?.id, 'progress' as const].filter(
    (id) => id !== undefined && id !== 'decades',
  )
