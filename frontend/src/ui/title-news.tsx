import { TITLE_NEWS, type NewsHeadline } from '@filmes/finder/news-headlines'
import { readTitleNews } from '#/content/title-news'
import { shortDate } from './dates'
import { AppLink } from './ds/button'
import { AskedFold } from './film-fold-read'

// Notícias (#3850, spec #3810), on a film's page: the Guardian's headlines about it, in a fold that reads them when it
// opens. The spoiler warning comes before them. The headline and the byline go as they came, in English, each a link
// to its article, under the logo the Guardian's terms ask for: the black one, which the dark theme turns white.

/** The headlines about a film; null when the server failed. */
export type LoadNews = (id: string) => Promise<readonly NewsHeadline[] | null>

const readNews: LoadNews = (id) => readTitleNews({ data: id })

export function TitleNews({
  id,
  load = readNews,
}: {
  /** The film's. */
  id: string
  load?: LoadNews
}) {
  return (
    <AskedFold
      id="noticias"
      words={TITLE_NEWS}
      ask={() => load(id)}
      className="pb-3"
      note="text-body-m"
      width="16rem"
    >
      {(news) => <Headlines news={news} />}
    </AskedFold>
  )
}

function Headlines({ news }: { news: readonly NewsHeadline[] }) {
  return (
    <div className="flex flex-col gap-2">
      <p className="max-w-[65ch] text-body-m text-fg-2">
        {TITLE_NEWS.warning} {TITLE_NEWS.language}
      </p>
      <ul className="flex flex-col">
        {news.map(({ headline, byline, date, url }) => (
          <li
            key={url}
            className="flex flex-col gap-0.5 border-t border-line py-3"
          >
            <AppLink
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              lang="en"
              className="max-w-[65ch] text-body-l text-pretty text-fg underline decoration-line-strong underline-offset-4 hover:decoration-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
            >
              {headline}
            </AppLink>
            <p className="text-caption text-fg-2">
              {byline && <span lang="en">{byline} · </span>}
              <span className="tabular-nums">{shortDate(date)}</span>
            </p>
          </li>
        ))}
      </ul>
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
    </div>
  )
}
