import {
  GROUP_STATS,
  percent,
  capitalized,
  YOU,
  membersOf,
  nameIn,
  type Member,
} from './group-members'
import { ratingText } from './ds/nota'
import { AppLink } from './ds/button'
import type {
  GroupChosenFilm,
  GroupStats,
  GroupReviewChoice,
  GroupYearInReview,
} from '@filmes/engine'
import { groupYearInReviewPath, groupStatsPath } from '#/content/paths'
import { sessionPath } from '#/content/session-paths'
import type { GroupStatsPage } from '#/platform/group-stats'
import { shortDate } from './dates'
import { BarList } from './ds/bar-list'
import { ChartTable } from './ds/chart-table'
import { FilmCover } from './ds/film-cover'
import { LineChart } from './ds/line-chart'
import { Icon } from './ds/icons'
import { Screen } from './ds/screen'
import { Avatar } from './ds/avatar'
import { Panel } from './ds/panel'
import { StatTile } from './ds/stat-tile'
import { Alert } from './ds/status'
import { NewSessionLink } from './session-frame'
import { useBack } from './came-from'
import { YOU_BACK } from './navigation'
import { householdPath } from '#/content/household-form'
import type {
  GroupYearInReviewPage,
  GroupYearInReviewSoon,
} from '#/platform/group-year-in-review'
import { ReviewSoon } from './year-in-review'

/** "Bruno", "Bruno e Iara", "Bruno, Iara e Teo". */
const together = (names: readonly string[]) =>
  names.length <= 1
    ? names.join('')
    : `${names.slice(0, -1).join(', ')} e ${names.at(-1)}`

/** A 0-to-1 liking as a mean on 1 to 10: "8,5 de 10". */
const tenScale = (liking: number) => ratingText(Math.round(liking * 100) / 10)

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
    mean: (liking: number) => `média ${tenScale(liking)}`,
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
  link: {
    label: 'Retrospectivas',
    year: (year: number) => `Retrospectiva de ${year}`,
  },
}

// A group's Estatísticas (#623, map #586), at `/estatisticas/grupo?p=a,b`:
// over the Sessions every Pessoa asked was in, the tiles (Sessions, told,
// films chosen, versions), the Filmes escolhidos with each reaction, who
// Puxou a escolha, the films most Trocado, the Climas and Restrições asked,
// each one's Satisfação after every told Session, her Aposta hit rate and
// the Compatibilidade of each pair. Each Pessoa keeps one colour, by her
// order in the address.

export function GroupStatsScreen({
  slugs,
  page,
  viewer,
}: {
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
      lead={GROUP_STATS.lead(names)}
      back={back}
      wide
    >
      {page && (
        <ReviewYears
          years={page.reviewYears}
          pathOf={(year) => groupYearInReviewPath(slugs, year)}
        />
      )}
      {page === null ? (
        <Alert>{GROUP_STATS.unavailable}</Alert>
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
      <Tiles stats={stats} />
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
      {group && <Compatibility pairs={stats.compatibility} members={members} />}
    </>
  )
}

/** The 10 most swapped films, each with who swapped it (#1428). */
function MostSwapped({
  stats,
  covers,
  name,
}: {
  stats: GroupStats
  covers: GroupStatsPage['covers']
  name: (n: string) => string
}) {
  if (stats.mostSwapped.length === 0) return null
  return (
    <Panel
      id="trocados"
      title={GROUP_STATS.swapped.title}
      lead={GROUP_STATS.swapped.lead}
    >
      <BarList
        caption={GROUP_STATS.swapped.caption}
        items={stats.mostSwapped.slice(0, 10).map((s) => ({
          label: s.title ?? GROUP_STATS.chosen.untitled,
          detail: GROUP_STATS.swapped.by(s.by.map((b) => name(b.name))),
          value: s.count,
          poster: covers[s.film] ?? null,
        }))}
      />
    </Panel>
  )
}

function Tiles({ stats }: { stats: GroupStats }) {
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
                  {[
                    shortDate(c.date),
                    ...c.reactions.map(
                      (r) =>
                        `${capitalized(name(r.person))} ${copy.reaction(r.rating, r.reaction)}`,
                    ),
                  ].join(' · ')}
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

function Compatibility({
  pairs,
  members,
}: {
  pairs: GroupStats['compatibility']
  members: readonly Member[]
}) {
  const copy = GROUP_STATS.compatibility
  // A grid where every pair reads "poucos filmes" says nothing (#1362).
  if (pairs.length === 0) return null
  const cell = (a: Member, b: Member) => {
    if (a.slug === b.slug) return '—'
    const pair = pairs.find(
      ({ people: [x, y] }) =>
        (x === a.slug && y === b.slug) || (x === b.slug && y === a.slug),
    )
    return pair === undefined
      ? copy.few
      : copy.cell(pair.agreement, pair.shared)
  }
  return (
    <Panel id="compatibilidade" title={copy.title} lead={copy.lead}>
      <div
        aria-label={copy.caption}
        className="scrollbar-pointer overflow-x-auto"
        role="region"
        tabIndex={0}
      >
        <ChartTable
          visible
          caption={copy.caption}
          head={[copy.corner, ...members.map((m) => m.name)]}
          rows={members.map((a) => [a.name, ...members.map((b) => cell(a, b))])}
        />
      </div>
    </Panel>
  )
}

/** The links to the Retrospectivas on offer (#625), the latest first,
 * each in the link's colour with its chevron (#1455); nothing without one. On the group's page and the Casa's. */
export function ReviewYears({
  years,
  pathOf,
}: {
  years: readonly number[]
  pathOf: (year: number) => string
}) {
  const copy = GROUP_YEAR_IN_REVIEW.link
  if (years.length === 0) return null
  return (
    <nav aria-label={copy.label}>
      <ul className="flex flex-wrap gap-x-md gap-y-xs">
        {years.map((year) => (
          <li key={year}>
            <AppLink
              href={pathOf(year)}
              className="inline-flex min-h-11 items-center gap-1 text-control-s text-brand-ink underline-offset-4 hover:underline"
            >
              {copy.year(year)}
              <Icon name="chevronRight" size={18} className="shrink-0" />
            </AppLink>
          </li>
        ))}
      </ul>
    </nav>
  )
}

// The Retrospectiva of a Casa or a group (#625, map #586), at
// `/casas/<slug>/retrospectiva/<ano>` and
// `/estatisticas/retrospectiva/<ano>?p=a,b`: their year together, read top
// to bottom in one narrow column: the numbers, the film they liked most,
// the one that divided them most, the Filmes escolhidos with each
// reaction, who Puxou a escolha, the Satisfação at the end of the year,
// the Apostas and the films most Trocado. Each Pessoa keeps one colour,
// by her order.

type Covers = GroupYearInReviewPage['covers']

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

/** What the page holds under its head: why there is no review yet, or
 * the review. */
function ReviewBody({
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
  if (page === null) return <Alert>{GROUP_YEAR_IN_REVIEW.unavailable}</Alert>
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
            ? householdPath(target.household)
            : groupStatsPath(slugs),
        label:
          household === null
            ? GROUP_YEAR_IN_REVIEW.backToGroup
            : GROUP_YEAR_IN_REVIEW.backToHousehold,
      }}
    >
      <ReviewBody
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
  covers: Covers
  members: readonly Member[]
}

function Story({ review, covers, members }: StoryProps) {
  const name = nameIn(members)
  return (
    <div className="mx-auto flex w-full max-w-[480px] flex-col gap-2xl">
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
      {review.mostSwapped.length > 0 && (
        <Panel
          id="trocados"
          title={GROUP_YEAR_IN_REVIEW.swapped.title}
          lead={GROUP_YEAR_IN_REVIEW.swapped.lead}
        >
          <BarList
            caption={GROUP_YEAR_IN_REVIEW.swapped.caption}
            items={review.mostSwapped.map((s) => ({
              label: s.title ?? GROUP_YEAR_IN_REVIEW.chosen.untitled,
              detail: GROUP_YEAR_IN_REVIEW.swapped.by(
                s.by.map((b) => name(b.name)),
              ),
              value: s.count,
              poster: covers[s.film] ?? null,
            }))}
          />
        </Panel>
      )}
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

/** Each one's reaction to a Filme escolhido: "Bruno 8 de 10". */
const reactionsOf = (
  choice: GroupChosenFilm,
  name: (slug: string) => string,
): string[] =>
  choice.reactions.map(
    (r) =>
      `${name(r.person)} ${GROUP_YEAR_IN_REVIEW.chosen.reaction(r.rating, r.reaction)}`,
  )

/** The film they liked most, or the one that divided them most. */
function Highlight({
  choice,
  covers,
  name,
  mean = false,
}: {
  choice: GroupReviewChoice
  covers: Covers
  name: (slug: string) => string
  mean?: boolean
}) {
  const title = choice.title ?? GROUP_YEAR_IN_REVIEW.chosen.untitled
  return (
    <div className="flex flex-col gap-xs">
      <FilmCover
        poster={covers[choice.film] ?? null}
        title={title}
        sizes="200px"
        className="w-full max-w-[200px]"
      />
      <p className="flex flex-col gap-2xs">
        <AppLink
          href={sessionPath(choice.session)}
          className="text-body text-ink"
        >
          {title}
        </AppLink>
        <span className="text-meta text-ink-2 tabular-nums">
          {[
            ...(mean ? [GROUP_YEAR_IN_REVIEW.liked.mean(choice.liking)] : []),
            ...reactionsOf(choice, name),
            shortDate(choice.date),
          ].join(' · ')}
        </span>
      </p>
    </div>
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
