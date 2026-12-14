import { AppLink } from '#/ui/app-link'
import type {
  GroupChosenFilm,
  GroupReviewChoice,
  GroupYearInReview,
} from '@filmes/engine'
import { householdPath } from '#/content/household-form'
import { groupStatsPath } from '#/content/paths'
import { sessionPath } from '#/content/session-paths'
import type {
  GroupYearInReviewPage,
  GroupYearInReviewSoon,
} from '#/platform/group-year-in-review'
import { shortDate } from './dates'
import { membersOf, nameIn, type Member } from './group-members'
import { Bets, Chosen } from './group-stats'
import { GROUP_YEAR_IN_REVIEW as COPY } from './group-year-in-review.copy'
import { BarList } from './kit/bar-list'
import { FilmCover } from './kit/film-cover'
import { Screen } from './ds/screen'
import { Avatar } from './kit/person'
import { Panel } from './ds/panel'
import { StatTile } from './kit/stat-tile'
import { Alert } from './kit/status'
import { ReviewSoon } from './year-in-review'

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
export type GroupReviewTarget =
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
  if (page === null) return <Alert>{COPY.unavailable}</Alert>
  if ('soon' in page)
    return <ReviewSoon text={COPY.soon(household, names, year)} />
  if (page.review.sessions === 0)
    return <p className="text-ink-2">{COPY.empty(household, names, year)}</p>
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
      title={COPY.title(household, names, year)}
      lead={COPY.lead(household, names, year)}
      back={{
        href:
          'household' in target
            ? householdPath(target.household)
            : groupStatsPath(slugs),
        label: household === null ? COPY.backToGroup : COPY.backToHousehold,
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
      <Tiles review={review} />
      {review.mostLiked && (
        <Panel id="mais-querido" title={COPY.liked.title}>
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
          title={COPY.divided.title}
          lead={COPY.divided.lead}
        >
          <Highlight choice={review.mostDivided} covers={covers} name={name} />
        </Panel>
      )}
      <Chosen chosen={review.chosen} covers={covers} name={name} />
      {review.pickedBy.length > 0 && (
        <Panel id="puxou" title={COPY.pickedBy.title} lead={COPY.pickedBy.lead}>
          <BarList
            caption={COPY.pickedBy.caption}
            items={review.pickedBy.map((p) => ({
              label: name(p.name),
              value: p.count,
            }))}
          />
        </Panel>
      )}
      {review.satisfaction && (
        <Satisfaction point={review.satisfaction} members={members} />
      )}
      <Bets bets={review.bets} members={members} />
      {review.mostSwapped.length > 0 && (
        <Panel
          id="trocados"
          title={COPY.swapped.title}
          lead={COPY.swapped.lead}
        >
          <BarList
            caption={COPY.swapped.caption}
            items={review.mostSwapped.map((s) => ({
              label: s.title ?? COPY.chosen.untitled,
              detail: COPY.swapped.by(s.by.map((b) => name(b.name))),
              value: s.count,
              poster: covers[s.film] ?? null,
            }))}
          />
        </Panel>
      )}
    </div>
  )
}

function Tiles({ review }: { review: GroupYearInReview }) {
  const { tiles } = COPY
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
    (r) => `${name(r.person)} ${COPY.chosen.reaction(r.rating, r.reaction)}`,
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
  const title = choice.title ?? COPY.chosen.untitled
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
            ...(mean ? [COPY.liked.mean(choice.liking)] : []),
            ...reactionsOf(choice, name),
            shortDate(choice.date),
          ].join(' · ')}
        </span>
      </p>
    </div>
  )
}

function Satisfaction({
  point,
  members,
}: {
  point: NonNullable<GroupYearInReview['satisfaction']>
  members: readonly Member[]
}) {
  const copy = COPY.satisfaction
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
