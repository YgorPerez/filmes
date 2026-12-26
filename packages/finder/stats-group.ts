import { shortDate, partsOf } from './dates.ts'
import {
  isPresent,
  percent,
  posterOf,
  stillCount,
  wholeOf,
  type StatsLine,
  type StatsPart,
  type StatsPartsPage,
} from './stats-parts.ts'
import {
  calendarOf,
  type StatsBar,
  type StatsChart,
  type StatsPerson,
} from './stats-page.ts'
import type { StatsPoster, StatsSaid } from './stats-reads.ts'
import { meanStarsLabel } from './stars.ts'
import { capitalized, listed, plural } from './words.ts'

// The Estatísticas of a group and of a Casa, and their Retrospectiva, once for the site, the phone and the TV (#3196,
// spec #3166, D26), as `StatsPartsPage`. What a client may know comes in `GroupValues`: the server leaves out of it
// the reactions and the names that client does not show.

type Reaction = 'liked' | 'neutral' | 'disliked'

/** A Filme escolhido with the Session that chose it. */
interface GroupFilm {
  readonly session: string
  /** `YYYY-MM-DD`. */
  readonly date: string
  readonly film: string
  readonly title: string | null
  readonly poster: string | null
  /** The keys of who Puxou a escolha. */
  readonly pickedBy: ReadonlyArray<string>
  readonly moods: ReadonlyArray<string>
  readonly constraints: ReadonlyArray<string>
  readonly reactions: ReadonlyArray<{
    readonly person: StatsPerson
    readonly rating: number | null
    readonly reaction: Reaction | null
  }>
}

interface Counted {
  readonly name: string
  readonly count: number
}

export interface GroupValues {
  readonly people: ReadonlyArray<StatsPerson>
  readonly sessions: number
  readonly told: number
  /** Absent in a Retrospectiva, which does not say it. */
  readonly versionsPerSession?: number
  /** The latest Session first. */
  readonly chosen: ReadonlyArray<GroupFilm>
  readonly pickedBy: ReadonlyArray<{
    readonly name: string
    /** Null for someone this client does not name. */
    readonly person: StatsPerson | null
    readonly count: number
  }>
  readonly swapped: ReadonlyArray<{
    readonly film: string
    readonly title: string | null
    readonly poster: string | null
    readonly count: number
    readonly by: ReadonlyArray<string>
  }>
  readonly moods: ReadonlyArray<Counted>
  readonly constraints: ReadonlyArray<Counted>
  /** Each one's, by her key, after every told Session, the oldest first;
   * a Retrospectiva has the last of the year. */
  readonly satisfaction: ReadonlyArray<{
    readonly session: string
    readonly date: string
    readonly people: Readonly<Record<string, number | null>>
    readonly disagreement: number | null
  }>
  readonly bets: ReadonlyArray<{
    readonly person: string
    readonly successes: number
    readonly failures: number
  }>
  readonly compatibility: ReadonlyArray<{
    readonly people: readonly [string, string]
    readonly agreement: number
    readonly shared: number
  }>
  /** Of a Retrospectiva: the Sessions of the film they liked most, with its
   * mean of 1 to 10, and of the one that divided them. */
  readonly review?: {
    readonly liked: { readonly session: string; readonly mean: number } | null
    readonly divided: { readonly session: string } | null
  }
}

export const GROUP_STATS = {
  empty: (names: ReadonlyArray<string>, year: number | null) =>
    year === null
      ? `${capitalized(listed(names))} ainda não dividiram uma Sessão.`
      : `${capitalized(listed(names))} não dividiram nenhuma Sessão em ${year}.`,
  chosen: {
    title: 'Títulos escolhidos',
    lead: 'O título de cada Sessão contada.',
    none: 'Nenhuma Sessão contada ainda. Conte como foi, e o título escolhido aparece aqui.',
  },
  sessions: (n: number) => (n === 1 ? 'Sessão' : 'Sessões'),
  told: (n: number) => (n === 1 ? 'contada' : 'contadas'),
  /** A Sessão chooses a film or a Série. */
  titles: (n: number) => (n === 1 ? 'título escolhido' : 'títulos escolhidos'),
  /** The lists per Sessão as the redos after the first, in whole numbers
   * (#1428): "4,3 listas por Sessão" was the app's word. */
  redos: (versionsPerSession: number) => {
    const n = Math.max(0, Math.round(versionsPerSession - 1))
    return n === 0
      ? 'Em média, cada Sessão ficou com a primeira lista.'
      : `Cada Sessão precisou, em média, de ${plural(n, 'refazer', 'refazeres')}.`
  },
  pickedBy: {
    title: 'Puxou a escolha',
    lead: 'Quem pôs o título escolhido em primeiro na Ordem, ou, sem Ordem, quem mais gostava dele. No empate, conta para cada um.',
    caption: 'Títulos escolhidos que cada um puxou',
  },
  swapped: {
    title: 'Mais trocados',
    lead: 'Os títulos trocados em mais Sessões, e por quem.',
  },
  moods: { title: 'Climas pedidos', caption: 'Climas, em quantas Sessões' },
  constraints: {
    title: 'Restrições pedidas',
    caption: 'Restrições, em quantas Sessões',
  },
  satisfaction: {
    title: 'Satisfação',
    lead: 'Depois de cada Sessão contada, quanto cada um gostou das últimas Sessões em grupo, de 0 a 100%. Quem fica atrás pesa mais na próxima escolha.',
    none: 'sem reação',
  },
  standing: {
    title: 'Satisfação no fim do ano',
    lead: 'Depois da última Sessão contada do ano, quanto cada um gostou das últimas Sessões em grupo. Quem fica atrás pesa mais na próxima escolha.',
    caption: 'Satisfação de cada um no fim do ano',
    none: 'sem reação nas últimas Sessões',
    disagreement: (value: number) =>
      `Discordância: ${percent(value)} entre o mais e o menos satisfeito.`,
  },
  bets: {
    title: 'Apostas',
    lead: 'De cada Aposta mostrada que teve resultado: quantas acertaram.',
    caption: 'Apostas de cada um',
    none: 'sem Aposta com resultado',
  },
  compatibility: {
    title: 'Compatibilidade',
    lead: 'Quanto as Notas de cada par concordam, nos títulos a que os dois deram Nota.',
    caption: 'Compatibilidade de cada par',
    few: 'poucos títulos',
  },
  liked: 'O título de que mais gostaram',
  divided: 'O título que mais dividiu',
  dividedLead: 'A maior distância entre a reação de um e a de outro.',
} as const

const SAID: Readonly<Record<Reaction, string>> = {
  liked: 'gostou',
  neutral: 'neutro',
  disliked: 'não gostou',
}

const saidOf = ({
  person,
  rating,
  reaction,
}: GroupFilm['reactions'][number]): StatsSaid => ({
  person,
  rating,
  words:
    rating !== null ? null : reaction === null ? 'sem reação' : SAID[reaction],
})

const chosenPoster = (one: GroupFilm): StatsPoster =>
  posterOf({
    id: one.film,
    title: one.title,
    poster: one.poster,
    day: one.date,
    session: one.session,
    under: [shortDate(one.date)],
    said: one.reactions.map(saidOf),
  })

/** Where a day falls in each view of the calendar. */
const keysOf = (date: string) => {
  const { year, month, day } = partsOf(date) ?? { year: 0, month: 0, day: 0 }
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay()
  return {
    months: `month:${String(month).padStart(2, '0')}`,
    years: `year:${year}`,
    weekdays: `weekday:${weekday === 0 ? 7 : weekday}`,
    days: `day:${date.slice(0, 10)}`,
  }
}

const every = (kind: string, from: number, to: number, width = 0) =>
  Array.from(
    { length: Math.max(0, to - from + 1) },
    (_, i) => `${kind}:${String(from + i).padStart(width, '0')}`,
  )

/** When the films were chosen, as a Pessoa's own calendar. */
const chosenCalendar = (
  chosen: GroupValues['chosen'],
  year: number | null,
): StatsChart | null => {
  if (chosen.length === 0) return null
  const keys = chosen.map((one) => keysOf(one.date))
  const barsOf = (
    view: keyof ReturnType<typeof keysOf>,
    all: ReadonlyArray<string>,
  ) =>
    all.map((key) => {
      const titles = keys.filter((one) => one[view] === key).length
      return { key, titles, viewings: titles, episodes: 0 }
    })
  const years = chosen.map((one) => Number(one.date.slice(0, 4)))
  const chart = calendarOf(
    {
      undated: 0,
      months: barsOf('months', every('month', 1, 12, 2)),
      years: barsOf(
        'years',
        every('year', Math.min(...years), Math.max(...years)),
      ),
      weekdays: barsOf('weekdays', every('weekday', 1, 7)),
      days: barsOf('days', [...new Set(keys.map((one) => one.days))].sort()),
    },
    { own: false, name: '', kind: 'all', year },
  )
  return (
    chart && {
      ...chart,
      title: GROUP_STATS.chosen.title,
      lead: GROUP_STATS.chosen.lead,
    }
  )
}

/** The films behind each value, by its key. */
const titlesOf = ({ chosen, swapped }: GroupValues) => {
  const found = new Map<string, StatsPoster[]>()
  const put = (key: string, poster: StatsPoster) =>
    found.set(key, [...(found.get(key) ?? []), poster])
  for (const one of chosen) {
    const poster = chosenPoster(one)
    for (const key of [
      'chosen',
      ...Object.values(keysOf(one.date)),
      `session:${one.session}`,
      ...one.pickedBy.map((person) => `picked:${person}`),
      ...one.moods.map((name) => `mood:${name}`),
      ...one.constraints.map((name) => `asked:${name}`),
    ])
      put(key, poster)
  }
  for (const { film, title, poster, count, by } of swapped)
    put(
      'swapped',
      posterOf({
        id: film,
        title,
        poster,
        under: [
          plural(count, 'Sessão', 'Sessões'),
          ...(by.length > 0 ? [capitalized(listed(by))] : []),
        ],
      }),
    )
  return Object.fromEntries(
    [...found].map(([key, posters]) => [key, wholeOf(posters)]),
  )
}

type Titles = StatsPartsPage['titles']

/** What `key` opens, under `caption`; nothing for one with no film. */
const behind = (titles: Titles, key: string, caption: string) =>
  key in titles ? [{ of: key, caption }] : []

const pickedPart = (values: GroupValues, titles: Titles): StatsPart | null => {
  const { pickedBy } = values
  if (pickedBy.length === 0) return null
  const most = Math.max(...pickedBy.map((one) => one.count))
  return {
    part: 'lines',
    id: 'puxou',
    ...GROUP_STATS.pickedBy,
    note: null,
    lines: pickedBy.map(({ name, person, count }, i): StatsLine => {
      const titlesSaid = plural(count, 'título', 'títulos')
      const caption = `${name}: ${titlesSaid}`
      return {
        id: person?.key ?? `outro ${i}`,
        name,
        people: person ? [person] : [],
        value: titlesSaid,
        bars: [{ person, share: count / most, said: null }],
        caption,
        behind: person ? behind(titles, `picked:${person.key}`, caption) : [],
      }
    }),
  }
}

const askedPart = (
  id: string,
  words: { readonly title: string; readonly caption: string },
  counted: ReadonlyArray<Counted>,
  kind: 'mood' | 'asked',
  titles: Titles,
): StatsPart | null => {
  if (counted.length === 0) return null
  const most = Math.max(...counted.map((one) => one.count))
  return {
    part: 'lines',
    id,
    ...words,
    lead: null,
    note: null,
    lines: counted.map(({ name, count }): StatsLine => {
      const value = plural(count, 'Sessão', 'Sessões')
      const caption = `${capitalized(name)}: ${value}`
      return {
        id: name,
        name: capitalized(name),
        people: [],
        value,
        bars: [{ person: null, share: count / most, said: null }],
        caption,
        behind: behind(titles, `${kind}:${name}`, caption),
      }
    }),
  }
}

/** Each one's bar after every told Session. */
const satisfactionPart = (
  { satisfaction, people, chosen }: GroupValues,
  titles: Titles,
): StatsPart | null => {
  if (satisfaction.length === 0 || people.length < 2) return null
  const words = GROUP_STATS.satisfaction
  const latest = Number(satisfaction.at(-1)?.date.slice(0, 4))
  const told = (value: number | null) =>
    value === null ? words.none : percent(value)
  const bars = satisfaction.map((point, i): StatsBar => {
    // The second Session of a day is its own row of the table.
    const nth = satisfaction
      .slice(0, i + 1)
      .filter(({ date }) => date === point.date).length
    const when = `${shortDate(point.date)}${nth === 1 ? '' : ` · ${nth}`}`
    const parts = people.map(({ key }) => {
      const value = point.people[key] ?? null
      return {
        value: value === null ? null : value * 100,
        said: told(value),
      }
    })
    const film = chosen.find((one) => one.session === point.session)
    return {
      key: `session:${point.session}`,
      label: shortDate(point.date, latest),
      value: Math.max(0, ...parts.map((part) => part.value ?? 0)),
      caption: `${when}: ${people.map(({ name }, i) => `${name} ${parts[i]?.said}`).join(', ')}`,
      detail: null,
      parts,
      behind: behind(
        titles,
        `session:${point.session}`,
        film?.title ? `${when}: ${film.title}` : when,
      ),
    }
  })
  return {
    part: 'chart',
    id: 'satisfacao',
    title: words.title,
    lead: words.lead,
    chart: {
      title: words.title,
      lead: words.lead,
      views: [
        {
          id: 'sessions',
          label: words.title,
          people,
          bars,
          // Where each one stands now.
          chosen: bars.at(-1)?.key ?? '',
          max: 100,
          head: ['Sessão', ...people.map(({ name }) => name)],
          rows: bars.map((bar) => [
            bar.caption.slice(0, bar.caption.indexOf(':')),
            ...(bar.parts ?? []).map((part) => part.said),
          ]),
        },
      ],
    },
  }
}

/** Each one's Satisfação at the year's end, in a Retrospectiva. */
const standingPart = ({
  satisfaction,
  people,
}: GroupValues): StatsPart | null => {
  const last = satisfaction.at(-1)
  if (last === undefined) return null
  const { title, lead, caption, none, disagreement } = GROUP_STATS.standing
  return {
    part: 'lines',
    id: 'satisfacao',
    title,
    lead,
    caption,
    note: last.disagreement === null ? null : disagreement(last.disagreement),
    lines: people.map((person): StatsLine => {
      const value = last.people[person.key] ?? null
      const said = value === null ? none : percent(value)
      return {
        id: person.key,
        name: person.name,
        people: [person],
        value: said,
        bars: [{ person, share: value ?? 0, said: null }],
        caption: `${person.name}: ${said}`,
        behind: [],
      }
    }),
  }
}

const betsPart = ({ bets, people }: GroupValues): StatsPart | null => {
  // No Aposta with a result: nothing to say, no section (#1362).
  if (!bets.some((bet) => bet.successes + bet.failures > 0)) return null
  const { none, ...words } = GROUP_STATS.bets
  return {
    part: 'lines',
    id: 'apostas',
    ...words,
    note: null,
    lines: people.map((person): StatsLine => {
      const { successes = 0, failures = 0 } =
        bets.find((bet) => bet.person === person.key) ?? {}
      const all = successes + failures
      const share = all === 0 ? 0 : successes / all
      const value =
        all === 0
          ? none
          : `${percent(share)} · ${plural(successes, 'acerto', 'acertos')}, ${plural(failures, 'fracasso', 'fracassos')}`
      return {
        id: person.key,
        name: person.name,
        people: [person],
        value,
        bars: [{ person, share, said: null }],
        caption: `${person.name}: ${value}`,
        behind: [],
      }
    }),
  }
}

/** A line per pair (#2835). */
const compatibilityPart = ({
  compatibility,
  people,
}: GroupValues): StatsPart | null => {
  // Every pair under "poucos títulos" says nothing (#1362).
  if (compatibility.length === 0) return null
  const { few, ...words } = GROUP_STATS.compatibility
  return {
    part: 'lines',
    id: 'compatibilidade',
    ...words,
    note: null,
    lines: people.flatMap((a, i) =>
      people.slice(i + 1).map((b): StatsLine => {
        const pair = compatibility.find(
          ({ people: both }) => both.includes(a.key) && both.includes(b.key),
        )
        const name = `${a.name} e ${b.name}`
        const value = pair
          ? `${percent(pair.agreement)} · ${plural(pair.shared, 'título', 'títulos')}`
          : few
        return {
          id: `${a.key} ${b.key}`,
          name,
          people: [a, b],
          value,
          bars: [{ person: null, share: pair?.agreement ?? 0, said: null }],
          caption: `${name}: ${value}`,
          behind: [],
        }
      }),
    ),
  }
}

const reviewParts = ({
  review,
  chosen,
}: GroupValues): ReadonlyArray<StatsPart> => {
  // A child's limit takes out the film, and with it what was said of it.
  const told = (one: { readonly session: string } | null | undefined) =>
    chosen.some(({ session }) => session === one?.session)
  return [
    review?.liked &&
      told(review.liked) && {
        part: 'shelf' as const,
        id: 'mais-querido',
        title: GROUP_STATS.liked,
        lead: `Média ${meanStarsLabel(review.liked.mean)}.`,
        of: `session:${review.liked.session}`,
        caption: GROUP_STATS.liked,
      },
    review?.divided &&
      told(review.divided) && {
        part: 'shelf' as const,
        id: 'mais-dividiu',
        title: GROUP_STATS.divided,
        lead: GROUP_STATS.dividedLead,
        of: `session:${review.divided.session}`,
        caption: GROUP_STATS.divided,
      },
  ].filter((part) => typeof part === 'object' && part !== null)
}

const chosenPart = (
  { chosen }: GroupValues,
  year: number | null,
): StatsPart => {
  const { title, lead, none } = GROUP_STATS.chosen
  const chart = chosenCalendar(chosen, year)
  return chart === null
    ? { part: 'words', id: 'escolhidos', title, lead: none }
    : { part: 'chart', id: 'escolhidos', title, lead, chart }
}

const swappedPart = ({ swapped }: GroupValues): StatsPart | null =>
  swapped.length === 0
    ? null
    : {
        part: 'shelf',
        id: 'trocados',
        ...GROUP_STATS.swapped,
        of: 'swapped',
        caption: GROUP_STATS.swapped.title,
      }

/** The Estatísticas of a group or a Casa, or their Retrospectiva when
 * `values` has a `review`. */
export const groupPage = (
  values: GroupValues,
  year: number | null,
): StatsPartsPage => {
  const { chosen, sessions, told, versionsPerSession } = values
  const titles = titlesOf(values)
  const total = chosen.length
  const label = GROUP_STATS.titles(total)
  return {
    hero:
      total === 0
        ? null
        : {
            value: total.toLocaleString('pt-BR'),
            label,
            note: null,
            of: 'chosen',
            caption: `${total.toLocaleString('pt-BR')} ${label}`,
          },
    counts: [
      stillCount(
        'sessions',
        sessions.toLocaleString('pt-BR'),
        GROUP_STATS.sessions(sessions),
      ),
      stillCount('told', told.toLocaleString('pt-BR'), GROUP_STATS.told(told)),
    ],
    people: values.people.length > 1 ? values.people : [],
    note:
      versionsPerSession === undefined || sessions === 0
        ? null
        : GROUP_STATS.redos(versionsPerSession),
    parts: [
      ...reviewParts(values),
      chosenPart(values, year),
      pickedPart(values, titles),
      values.review === undefined
        ? satisfactionPart(values, titles)
        : standingPart(values),
      swappedPart(values),
      askedPart('climas', GROUP_STATS.moods, values.moods, 'mood', titles),
      askedPart(
        'restricoes',
        GROUP_STATS.constraints,
        values.constraints,
        'asked',
        titles,
      ),
      betsPart(values),
      compatibilityPart(values),
    ].filter(isPresent),
    titles,
  }
}
