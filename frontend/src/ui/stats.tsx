import type { StatsKind } from '@filmes/finder/stats-kind'
import type { ReactNode } from 'react'
import type { StatsOrder } from '@filmes/finder/stats-lists'
import { nothingSeen, type StatsScope } from '@filmes/finder/stats-page'
import { STATS } from '@filmes/finder/stats-words'
import {
  importsPath,
  personPath,
  publicStatsPath,
  publicYearInReviewPath,
  statsPath,
  yearInReviewPath,
} from '#/content/paths'
import {
  readPublicStatsEntries,
  readPublicStatsTitles,
  readStatsEntries,
  readStatsTitles,
} from '#/content/stats'
import type { StatsFaces, StatsPosters, StatsSitePage } from '#/platform/stats'
import { useBack } from './came-from'
import { YOU_BACK } from './dates'
import { AppLink } from './ds/button'
import { buttonClass } from './ds/button-class'
import { Alert } from './ds/notice'
import { Screen } from './ds/page-head'
import { PUBLIC_STATS } from './household-settings'
import { StatsChoice, StatsSections } from './stats-opening'
import { ReviewLink } from './stats-years'

// Where the Estatísticas lead: the year and the kind are addresses (`?ano=2025&tipo=series`, #621, #629). A year with
// her Retrospectiva on offer (#624) leads to it at the page's end; in the app every year does, since the Retrospectiva
// of a year not offered yet says when it opens, and "Sempre" leads to the latest one on offer (#927). On her Perfil
// (#627) the links are the public ones.

/** Where a tab and a Retrospectiva lead. */
interface StatsLinks {
  readonly stats: (slug: string, year: number | null, kind: StatsKind) => string
  readonly review: (slug: string, year: number, kind: StatsKind) => string
  /** The Retrospectiva page tells a year not offered yet too (#927), so
   * every year tab leads to it. */
  readonly anyYear?: boolean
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

// A Pessoa's Estatísticas (#620, map #586), at `/pessoas/<slug>/estatisticas`: what to count and the year, every
// section of it (`stats-opening.tsx`, #3193, #3194) and, last, the way to the Retrospectiva.

type StatsScreenProps = {
  slug: string
  /** Meu gosto's Dono looking at her own. */
  own: boolean
  /** Null when the engine cannot run here. */
  page: StatsSitePage | null
  /** The year shown; all time unless said. */
  year?: number | null
  /** What the page counts (#629); everything unless said. */
  kind?: StatsKind
}

export function StatsScreen({
  slug,
  own,
  page,
  year = null,
  kind = 'all',
}: StatsScreenProps) {
  const name = page?.name ?? slug
  const back = useBack({
    href: own ? YOU_BACK.href : personPath(slug, own),
    label: STATS.back(own, name),
  })
  return (
    <Screen title={STATS.title(own, name)} back={back} wide>
      {page === null ? (
        <Alert>{STATS.unavailable}</Alert>
      ) : (
        <StatsBody
          slug={slug}
          page={page}
          scope={{ own, name, kind, year }}
          links={OWN_LINKS}
          readTitles={(asked) =>
            readStatsTitles({ data: { person: slug, ...asked } })
          }
          readEntries={(asked) =>
            readStatsEntries({ data: { person: slug, ...asked } })
          }
          importing={
            <AppLink href={importsPath(slug, own)} className={buttonClass()}>
              {STATS.importLink}
            </AppLink>
          }
        />
      )}
    </Screen>
  )
}

type Asked = {
  year: number | null
  kind: StatsKind
  of: string
  offset: number
}

/** Sempre and each year with something seen or shown, the latest first. */
const periodsOf = (seen: ReadonlyArray<number>, year: number | null) => {
  const years = [...new Set([...seen, ...(year === null ? [] : [year])])]
  return years.length === 0 ? [] : [null, ...years.toSorted((a, b) => b - a)]
}

/** The page under its title, her own or her Perfil's. */
function StatsBody({
  slug,
  page: { opening, reviewYears },
  scope,
  links,
  readTitles,
  readEntries,
  importing,
}: {
  slug: string
  page: StatsSitePage
  scope: StatsScope
  links: StatsLinks
  readTitles: (asked: Asked) => Promise<StatsPosters | null>
  readEntries: (
    asked: Asked & { order: StatsOrder },
  ) => Promise<StatsFaces | null>
  /** The way out of a page with nothing at all, for a Dono. */
  importing?: ReactNode
}) {
  const { year, kind } = scope
  const review = reviewOf(year, reviewYears, links)
  return (
    <>
      <StatsChoice
        kind={kind}
        year={year}
        years={periodsOf(opening.values.periods, year)}
        hrefOf={(y, k) => links.stats(slug, y, k)}
      />
      {opening.values.titles === 0 ? (
        <div className="flex flex-col items-start gap-2.5">
          <p className="text-fg-2">{nothingSeen(scope)}</p>
          {year === null && kind === 'all' && importing}
        </div>
      ) : (
        <StatsSections
          key={`${kind} ${year}`}
          opening={opening}
          scope={scope}
          subject={links.stats(slug, null, 'all')}
          readTitles={(of, offset) => readTitles({ year, kind, of, offset })}
          readEntries={(of, order, offset) =>
            readEntries({ year, kind, of, order, offset })
          }
        />
      )}
      {review !== null && (
        <ReviewLink year={review} href={links.review(slug, review, kind)} />
      )}
    </>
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
  year = null,
  kind = 'all',
}: {
  handle: string
  /** Null when the engine cannot run here. */
  page: StatsSitePage | null
  /** The year shown; all time unless said. */
  year?: number | null
  /** What the page counts (#629); everything unless said. */
  kind?: StatsKind
}) {
  const name = page?.name ?? handle
  return (
    <Screen
      title={STATS.title(false, name)}
      back={{ href: `/u/${handle}`, label: PUBLIC_STATS.back(name) }}
      wide
    >
      {page === null ? (
        <Alert>{STATS.unavailable}</Alert>
      ) : (
        <StatsBody
          slug={handle}
          page={page}
          scope={{ own: false, name, kind, year }}
          links={PUBLIC_LINKS}
          readTitles={(asked) =>
            readPublicStatsTitles({ data: { handle, ...asked } })
          }
          readEntries={(asked) =>
            readPublicStatsEntries({ data: { handle, ...asked } })
          }
        />
      )}
    </Screen>
  )
}
