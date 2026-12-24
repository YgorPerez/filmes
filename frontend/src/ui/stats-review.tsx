import { useState, type ReactNode } from 'react'
import { useHydrated } from '@tanstack/react-router'
import type { YearStory } from '@filmes/engine'
import { statsPage, STATS_PAGE } from '@filmes/finder/stats-page'
import { reviewParts } from '@filmes/finder/stats-review'
import { STATS } from '@filmes/finder/stats-words'
import {
  publicStatsPath,
  publicYearInReviewImagePath,
  publicYearInReviewPath,
  statsPath,
  yearInReviewPath,
  type StatsKind,
} from '#/content/paths'
import {
  readPublicStatsEntries,
  readPublicStatsTitles,
  readStatsEntries,
  readStatsTitles,
} from '#/content/stats'
import { reviewValuesOf } from '#/content/stats-values'
import type {
  PublicYearInReviewSitePage,
  YearInReviewSitePage,
  YearInReviewSoon,
} from '#/platform/stats'
import { AppLink, Button } from './ds/button'
import { buttonClass, formButtonClass } from './ds/button-class'
import { Alert } from './ds/notice'
import { Screen } from './ds/page-head'
import { SegmentedLinks } from './ds/segmented-links'
import { Most, Rankings } from './stats-lists'
import { Chart, Counts, SIDE_BY_SIDE, Time } from './stats-opening'
import { Parts } from './stats-parts'
import type { StatsSource } from './stats-titles'
import { ReviewSoon } from './stats-years'
import {
  hasShows,
  YEAR_IN_REVIEW,
  YEAR_IN_REVIEW_CARD,
} from './year-in-review-words'

// A Pessoa's Retrospectiva (#624, map #586), at `/pessoas/<slug>/retrospectiva/<ano>` and, on her Perfil (#627),
// `/u/<handle>/retrospectiva/<ano>`: her year as a story over the charts of her Estatísticas (#3196, spec #3166, D26),
// with their tap. The time and the counts, her highest Notas, the first, every fiftieth and the last, when she watched,
// what she saw most, her Sessões, and who and what appeared most. Her Perfil's leaves out the Sessões, and its charts
// read what a visitor may see. "Filmes / Séries / Tudo" (#629) picks what it counts.

const KINDS = ['films', 'shows', 'all'] as const

/** "Filmes / Séries / Tudo" (#629): what the Retrospectiva tells, each a link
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

// Her Retrospectiva's image to share (#628): "Compartilhar" opens the system share sheet with the PNG itself where
// the browser shares files (a phone), else saves it as "Baixar imagem" does. "Baixar imagem" is a plain link. Dismissing the sheet says nothing. On her own Retrospectiva and on her
// Perfil's (#1044).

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
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap gap-2">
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
      <p role="status" className="text-caption text-fg-2 empty:hidden">
        {failed && copy.failed}
      </p>
    </div>
  )
}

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
  page: YearInReviewSitePage | YearInReviewSoon | null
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
      wide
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
          page={page}
          scope={{ own, name, kind, year }}
          subject={statsPath(slug, null, 'all')}
          readTitles={(of, offset) =>
            readStatsTitles({
              data: { person: slug, year, kind, of, offset },
            })
          }
          readEntries={(of, order, offset) =>
            readStatsEntries({
              data: { person: slug, year, kind, of, order, offset },
            })
          }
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

/** Whether the story has anything of the kind to tell. */
const reviewHas = (review: YearStory, kind: StatsKind) =>
  kind === 'films'
    ? review.totals.viewings > 0
    : kind === 'shows'
      ? hasShows(review.shows)
      : review.totals.viewings > 0 || hasShows(review.shows)

type ReviewBodyProps = {
  page: YearInReviewSitePage | PublicYearInReviewSitePage
  /** Whose lists they are: her own page's, or her Perfil's. */
  subject: string
  kindHref: (kind: StatsKind) => string
  empty: (kind: StatsKind) => string
  /** Over the story when it has one: the share (#628). */
  children?: ReactNode
} & Pick<StatsSource, 'scope' | 'readTitles' | 'readEntries'>

/** The kind switch, once she has a Série de TV in the year, and the story
 * of the kind, or what it says without one. */
function ReviewBody({
  page,
  subject,
  kindHref,
  empty,
  children,
  ...asking
}: ReviewBodyProps) {
  const { review } = page
  const { kind } = asking.scope
  const switchable = kind !== 'films' || hasShows(review.shows)
  return (
    <>
      {switchable && <StatsKindTabs current={kind} href={kindHref} />}
      {reviewHas(review, kind) ? (
        <>
          {children}
          <Story key={kind} page={page} subject={subject} {...asking} />
        </>
      ) : (
        <p className="text-fg-2">{empty(kind)}</p>
      )}
    </>
  )
}

/** The story, read top to bottom. */
function Story({
  page: { review, covers, opening },
  subject,
  ...asking
}: Pick<ReviewBodyProps, 'page' | 'subject'> &
  Pick<StatsSource, 'scope' | 'readTitles' | 'readEntries'>) {
  const { scope } = asking
  const page = statsPage(opening.values, scope)
  const story = reviewParts(reviewValuesOf(review, covers), scope.kind)
  const source: StatsSource = {
    ...asking,
    key: [subject, scope.kind, String(scope.year)],
    first: { ...opening, titles: { ...opening.titles, ...story.titles } },
  }
  return (
    <>
      <div className="flex min-w-0 flex-col gap-2">
        <Time time={page.time} source={source} />
        <Counts
          label={STATS_PAGE.counts}
          counts={page.counts}
          source={source}
        />
      </div>
      <div className={SIDE_BY_SIDE}>
        <Parts
          parts={story.parts.filter(({ id }) => id !== 'sessoes')}
          source={source}
        />
        {page.calendar && (
          <Chart id="calendario" chart={page.calendar} source={source}>
            <Counts
              wide
              label={STATS_PAGE.facts}
              counts={page.facts}
              source={source}
            />
          </Chart>
        )}
        <Most most={page.most} source={source} />
        <Parts
          parts={story.parts.filter(({ id }) => id === 'sessoes')}
          source={source}
        />
      </div>
      <Rankings page={page} source={source} />
    </>
  )
}

export function PublicYearInReviewScreen({
  handle,
  year,
  page,
  kind = 'films',
}: {
  handle: string
  year: number
  /** Null when the engine cannot run here. */
  page: PublicYearInReviewSitePage | null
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
      wide
    >
      {page === null ? (
        <Alert>{YEAR_IN_REVIEW.unavailable}</Alert>
      ) : (
        <ReviewBody
          page={page}
          scope={{ own: false, name, kind, year }}
          subject={publicStatsPath(handle, null, 'all')}
          readTitles={(of, offset) =>
            readPublicStatsTitles({ data: { handle, year, kind, of, offset } })
          }
          readEntries={(of, order, offset) =>
            readPublicStatsEntries({
              data: { handle, year, kind, of, order, offset },
            })
          }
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
