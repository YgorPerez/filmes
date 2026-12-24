import { useState, type ReactNode } from 'react'
import { useHydrated } from '@tanstack/react-router'
import {
  nothingSeen,
  statsPage,
  STATS_PAGE,
  type StatsScope,
} from '@filmes/finder/stats-page'
import {
  reviewFacts,
  reviewLead,
  reviewParts,
  reviewYears,
} from '@filmes/finder/stats-review'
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
import { Most, Rankings } from './stats-lists'
import { Chart, Counts, SIDE_BY_SIDE, StatsChoice, Time } from './stats-opening'
import { Parts } from './stats-parts'
import type { StatsSource } from './stats-titles'
import { ReviewSoon } from './stats-years'
import { YEAR_IN_REVIEW, YEAR_IN_REVIEW_SHARE } from './year-in-review-words'

// A Pessoa's Retrospectiva (#624, map #586), at `/pessoas/<slug>/retrospectiva/<ano>` and, on her Perfil (#627),
// `/u/<handle>/retrospectiva/<ano>`: her year as a story over the charts of her Estatísticas (#3196, spec #3166, D26),
// with their tap. What it counts and the years on offer stand over it, as on the Estatísticas, and each kind has its own
// story (#3321, spec #3290). The time and the counts, her highest Notas, the first, every fiftieth and the last, the
// Séries she began and finished, when she watched, what she saw most, her Sessões, and who and what appeared most. Her
// Perfil's leaves out the Sessões, and its charts read what a visitor may see.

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
  children,
}: {
  /** The story image (1080×1920). */
  href: string
  fileName: string
  /** The share sheet's title. */
  title: string
  /** After them, in the same line. */
  children?: ReactNode
}) {
  const copy = YEAR_IN_REVIEW_SHARE
  const hydrated = useHydrated()
  const [failed, setFailed] = useState(false)
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-center gap-2">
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
        {children}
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
    <YearInReviewShare
      href={publicYearInReviewImagePath(slug, year, 'story', kind)}
      fileName={YEAR_IN_REVIEW_SHARE.fileName(slug, year, kind)}
      title={YEAR_IN_REVIEW_SHARE.title(name, year)}
    >
      <AppLink
        className={formButtonClass({ variant: 'link' })}
        href={publicYearInReviewPath(slug, year, kind)}
      >
        Ver como aparece no Perfil
      </AppLink>
    </YearInReviewShare>
  )
}

export function YearInReviewScreen({
  slug,
  own,
  year,
  page,
  kind = 'all',
}: {
  slug: string
  /** Meu gosto's Dono looking at her own. */
  own: boolean
  year: number
  /** `soon` for a year not offered yet (#927); null when the engine cannot
   * run here. */
  page: YearInReviewSitePage | YearInReviewSoon | null
  /** What the story counts (#629); everything unless said. */
  kind?: StatsKind
}) {
  const name = page?.name ?? slug
  const scope = { own, name, kind, year }
  return (
    <Screen
      title={YEAR_IN_REVIEW.title(own, name, year)}
      lead={reviewLead(scope)}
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
          scope={scope}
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
          hrefOf={(y, k) => yearInReviewPath(slug, y, k)}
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

type ReviewScope = StatsScope & { readonly year: number }

type ReviewBodyProps = {
  page: YearInReviewSitePage | PublicYearInReviewSitePage
  scope: ReviewScope
  /** Whose lists they are: her own page's, or her Perfil's. */
  subject: string
  hrefOf: (year: number, kind: StatsKind) => string
  /** Over the story when it has one: the share (#628). */
  children?: ReactNode
} & Pick<StatsSource, 'readTitles' | 'readEntries'>

/** What it counts and the year, always in sight, and the story of the kind,
 * or what it says without one. */
function ReviewBody({ page, hrefOf, children, ...told }: ReviewBodyProps) {
  const { scope } = told
  const { kind, year } = scope
  return (
    <>
      <StatsChoice
        kind={kind}
        year={year}
        years={reviewYears(page.reviewYears, year)}
        hrefOf={(y, k) => hrefOf(y ?? year, k)}
      />
      {page.opening.values.titles === 0 ? (
        <p className="text-fg-2">{nothingSeen(scope)}</p>
      ) : (
        <>
          {children}
          <Story key={`${kind} ${year}`} page={page} {...told} />
        </>
      )}
    </>
  )
}

/** The story, read top to bottom. */
function Story({
  page: { review, covers, opening },
  subject,
  ...asking
}: Omit<ReviewBodyProps, 'hrefOf' | 'children'>) {
  const { scope } = asking
  const page = statsPage(opening.values, scope)
  const story = reviewParts(
    reviewValuesOf(review, covers),
    scope.kind,
    opening.values.numbers,
  )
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
              counts={reviewFacts(page.facts)}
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
  kind = 'all',
}: {
  handle: string
  year: number
  /** Null when the engine cannot run here. */
  page: PublicYearInReviewSitePage | null
  /** What the story counts (#629); everything unless said. */
  kind?: StatsKind
}) {
  const name = page?.review.name ?? handle
  const scope = { own: false, name, kind, year }
  return (
    <Screen
      title={YEAR_IN_REVIEW.title(false, name, year)}
      lead={reviewLead(scope)}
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
          scope={scope}
          subject={publicStatsPath(handle, null, 'all')}
          readTitles={(of, offset) =>
            readPublicStatsTitles({ data: { handle, year, kind, of, offset } })
          }
          readEntries={(of, order, offset) =>
            readPublicStatsEntries({
              data: { handle, year, kind, of, order, offset },
            })
          }
          hrefOf={(y, k) => publicYearInReviewPath(handle, y, k)}
        >
          <YearInReviewShare
            href={publicYearInReviewImagePath(handle, year, 'story', kind)}
            fileName={YEAR_IN_REVIEW_SHARE.fileName(handle, year, kind)}
            title={YEAR_IN_REVIEW_SHARE.title(name, year)}
          />
        </ReviewBody>
      )}
    </Screen>
  )
}
