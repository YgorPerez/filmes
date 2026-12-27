import {
  NEWS_HELD_MS,
  type NewsHeadline,
  TITLE_NEWS,
} from '@filmes/finder/news-headlines'
import { useEffect, useState } from 'react'
import { shortDate } from './dates'
import { AppLink } from './ds/button'
import { SECTION_IDS } from './film-sections'
import { usePageClient } from './page-client'
import { PreviewCard, PreviewSection } from './preview-section'
import { newsQuery } from './title-news-query'

// Notícias (#3850, #4537), on a film's page: a rail of the Guardian's articles about it, each a card with its photo,
// its headline, its byline and its day, that opens the article. They are asked for as she comes near. The spoiler
// warning comes before them. The headline and the byline go as they came, in English and whole, under the logo the
// Guardian's terms ask for: the black one, which the dark theme turns white. The photo comes straight from the
// Guardian, and is never cropped: a credit may be in it.

const CARD = { width: 'w-72', height: 'h-80' }

export function TitleNews({ id }: { /** The film's. */ id: string }) {
  const client = usePageClient()
  const [round, setRound] = useState(0)
  // Nobody may keep them for a day, and a page can stay open for one: this one
  // lets go of them, and asks again if she is still there.
  useEffect(() => {
    const timer = setTimeout(() => {
      client.removeQueries({ queryKey: newsQuery(id).queryKey })
      setRound(round + 1)
    }, NEWS_HELD_MS)
    return () => clearTimeout(timer)
  }, [client, id, round])
  return (
    <PreviewSection
      key={round}
      id={SECTION_IDS.news}
      words={TITLE_NEWS}
      query={newsQuery(id)}
      card={CARD}
      above={() => (
        <p className="max-w-[65ch] text-body-m text-fg-2">
          {TITLE_NEWS.warning} {TITLE_NEWS.language}
        </p>
      )}
      below={() => <GuardianLogo />}
    >
      {(news) =>
        news.map((article) => (
          <PreviewCard key={article.url}>
            <Article {...article} />
          </PreviewCard>
        ))
      }
    </PreviewSection>
  )
}

/** The words take the room they need, and under a long headline the photo gives
 * way: no headline is ever cut. */
function Article({ headline, byline, date, url, photo }: NewsHeadline) {
  const [failed, setFailed] = useState(false)
  const pictured = !!photo && !failed
  return (
    <AppLink
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className={`group/news flex size-full flex-col rounded-md text-fg focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-ink ${pictured ? 'gap-2' : 'justify-between gap-3 border border-line bg-raised p-4 hover:border-line-strong'}`}
    >
      {pictured && (
        <span className="relative aspect-5/3 min-h-0 overflow-hidden rounded-md bg-sunken">
          <img
            src={photo}
            alt=""
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            // The Guardian does not say why, and the card reads without it.
            onError={() => setFailed(true)}
            className="absolute inset-0 size-full object-contain"
          />
        </span>
      )}
      <span
        lang="en"
        className={`shrink-0 break-words underline-offset-4 group-hover/news:underline ${pictured ? 'text-title-s' : 'text-title-m'}`}
      >
        {headline}
      </span>
      <span className="shrink-0 text-caption text-fg-2">
        {byline && <span lang="en">{byline} · </span>}
        <span className="tabular-nums">{shortDate(date)}</span>
      </span>
    </AppLink>
  )
}

const GuardianLogo = () => (
  <AppLink
    href="https://www.theguardian.com"
    target="_blank"
    rel="noopener noreferrer"
    className="self-start"
  >
    <img
      src="/brand/powered-by-guardian-black.png"
      alt={TITLE_NEWS.logo}
      lang="en"
      width={140}
      height={45}
      style={{ filter: 'var(--logo-filter)' }}
    />
  </AppLink>
)
