import { useSyncExternalStore } from 'react'
import { groupPage } from '@filmes/finder/stats-group'
import { reviewYears } from '@filmes/finder/stats-review'
import { STATS } from '@filmes/finder/stats-words'
import { listed } from '@filmes/finder/words'
import {
  groupStatsPath,
  groupYearInReviewPath,
  householdYearInReviewPath,
} from '#/content/paths'
import { householdPath } from '#/content/session-request'
import {
  groupReviewValuesOf,
  groupValuesOf,
  personIn,
} from '#/content/stats-values'
import type {
  GroupStatsPage,
  GroupYearInReviewPage,
  GroupYearInReviewSoon,
} from '#/platform/stats'
import { useBack } from './came-from'
import { YOU_BACK } from './dates'
import { Alert } from './ds/notice'
import { Screen } from './ds/page-head'
import { capitalized, membersOf, YOU, type Member } from './household-settings'
import { NewSessionLink } from './session-frame'
import { ShareButton } from './share-button'
import { StatsParts } from './stats-parts'
import { sourceHere } from './stats-source'
import { ReviewSoon, ReviewYears, YearChoice, YearTabs } from './stats-years'

// A group's Estatísticas (#623, map #586), at `/estatisticas/grupo?p=a,b`, and a Casa's, on its page (#626): over the
// Sessions every Pessoa asked was in, or the Casa's own, when the films were chosen, who Puxou a escolha, each one's
// Satisfação, the films most Trocado, the Climas and Restrições asked, the Apostas and the Compatibilidade. And their
// Retrospectiva (#625), at `/casas/<slug>/retrospectiva/<ano>` and `/estatisticas/retrospectiva/<ano>?p=a,b`. What each
// shows and its words come from `packages/finder/stats-group.ts` (#3196, spec #3166, D26), drawn by `stats-parts.tsx`.

const GROUP_STATS = {
  /** "Estatísticas de Iara e Teo"; with the Dono who looks, "Suas
   * estatísticas com Iara" (#1096). */
  title: (names: readonly string[]) =>
    names[0] !== YOU
      ? `Estatísticas de ${listed(names)}`
      : names.length === 1
        ? 'Suas estatísticas'
        : `Suas estatísticas com ${listed(names.slice(1))}`,
  unavailable: STATS.unavailable,
  empty: (names: readonly string[]) =>
    names.length === 1
      ? `${capitalized(names[0] ?? '')} ainda não esteve em nenhuma Sessão.`
      : `${capitalized(listed(names))} ainda não dividiram uma Sessão.`,
  newSession: 'O que assistir?',
}

const GROUP_YEAR_IN_REVIEW = {
  /** The Casa's name, or the group's names. */
  title: (household: string | null, names: readonly string[], year: number) =>
    household === null
      ? `Retrospectiva de ${year} de ${listed(names)}`
      : `${household}: Retrospectiva de ${year}`,
  lead: (household: string | null, names: readonly string[], year: number) =>
    household === null
      ? `O ${year} de ${listed(names)} no cinema, contado pelas Sessões que dividiram.`
      : `O ${year} no cinema, contado pelas Sessões que saíram desta Casa.`,
  backToHousehold: 'Casa',
  backToGroup: 'Estatísticas do grupo',
  unavailable:
    'Não deu para ler a Retrospectiva agora. Tente de novo daqui a pouco.',
  empty: (household: string | null, names: readonly string[], year: number) =>
    household === null
      ? `${listed(names)} não dividiram nenhuma Sessão em ${year}.`
      : `Nenhuma Sessão saiu desta Casa em ${year}.`,
  /** A year not offered yet (#927). */
  soon: (household: string | null, names: readonly string[], year: number) => ({
    title: `Ainda pouco em ${year}`,
    body:
      household === null
        ? `A Retrospectiva de ${year} de ${listed(names)} abre em 1º de dezembro de ${year}, com o ano quase inteiro para contar.`
        : `A Retrospectiva de ${year} desta Casa abre em 1º de dezembro de ${year}, com o ano quase inteiro para contar.`,
  }),
}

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
    <Screen title={GROUP_STATS.title(names)} back={back} wide>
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
        <Alert>{GROUP_STATS.unavailable}</Alert>
      ) : page.stats.sessions === 0 ? (
        <div className="flex flex-col items-start gap-2.5">
          <p className="text-fg-2">{GROUP_STATS.empty(names)}</p>
          <NewSessionLink>{GROUP_STATS.newSession}</NewSessionLink>
        </div>
      ) : (
        <GroupStatsSections page={page} year={year} viewer={viewer} />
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

/** Every section of a group's or a Casa's, whose films lead to the Session
 * that chose them. */
export function GroupStatsSections({
  page: { stats, covers, names },
  year,
  viewer,
}: {
  page: Pick<GroupStatsPage, 'stats' | 'covers' | 'names'>
  year: number | null
  /** The Dono who looks, as "Você" (#1233). */
  viewer?: string
}) {
  const page = groupPage(
    groupValuesOf(stats, {
      personOf: personIn(names, viewer),
      covers,
      reactions: true,
    }),
    year,
  )
  return (
    <StatsParts
      page={page}
      source={sourceHere(JSON.stringify(stats), page.titles, year)}
    />
  )
}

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

/** The site's address does not change, and the server does not know it. */
const never = () => () => {}

/** Share just the address. Membership is checked again when it opens. A
 * group's page has no Compartilhar on purpose (#2835): its address names
 * Pessoas, and whoever does not see all of them (#516) gets the 404. */
function HouseholdShare({ slug, year }: { slug: string; year: number }) {
  const origin = useSyncExternalStore(
    never,
    () => window.location.origin,
    () => null,
  )
  if (origin === null) return null
  return (
    <div className="flex flex-col items-start gap-1.5">
      <ShareButton
        url={origin + householdYearInReviewPath(slug, year)}
        title={'Retrospectiva de ' + year}
        text={'Retrospectiva de ' + year}
      />
      <p className="text-caption text-fg-2">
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
  if (page === null) return <Alert>{GROUP_YEAR_IN_REVIEW.unavailable}</Alert>
  if ('soon' in page)
    return (
      <ReviewSoon text={GROUP_YEAR_IN_REVIEW.soon(household, names, year)} />
    )
  if (page.review.sessions === 0)
    return (
      <p className="text-fg-2">
        {GROUP_YEAR_IN_REVIEW.empty(household, names, year)}
      </p>
    )
  // Each year starts from its own most telling bars.
  return <GroupStory key={year} page={page} />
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
  const pathOf = (one: number) =>
    'household' in target
      ? householdYearInReviewPath(target.household, one)
      : groupYearInReviewPath(slugs, one)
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
      wide
    >
      {page && 'review' in page && (
        <YearChoice
          year={year}
          years={reviewYears(page.reviewYears, year)}
          hrefOf={(one) => pathOf(one ?? year)}
        />
      )}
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

function GroupStory({
  page: { people, review, covers },
}: {
  page: GroupYearInReviewPage
}) {
  const page = groupPage(
    groupReviewValuesOf(review, {
      personOf: personIn(
        Object.fromEntries(people.map(({ slug, name }) => [slug, name])),
      ),
      covers,
      reactions: true,
    }),
    review.year,
  )
  return (
    <StatsParts
      page={page}
      source={sourceHere(JSON.stringify(review), page.titles, review.year)}
    />
  )
}
