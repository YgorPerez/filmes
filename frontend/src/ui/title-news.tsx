import { reportFailure } from '@filmes/finder/failure-report'
import { TITLE_NEWS, type NewsHeadline } from '@filmes/finder/news-headlines'
import { useState } from 'react'
import { readTitleNews } from '#/content/title-news'
import { shortDate } from './dates'
import { AppLink, PendingLine } from './ds/button'
import { FoldRow } from './ds/fold-row'

// Notícias (#3850, spec #3810), on a film's page: the Guardian's headlines about it, in a fold that reads them when it
// opens. The spoiler warning comes before them. The headline and the byline go as they came, in English, each a link
// to its article, under the logo the Guardian's terms ask for.

/** The headlines about a film; null when the server failed. */
export type LoadNews = (id: string) => Promise<readonly NewsHeadline[] | null>

const readNews: LoadNews = (id) => readTitleNews({ data: id })

type Read =
  | { state: 'closed' | 'loading' | 'failed' }
  | { state: 'done'; news: readonly NewsHeadline[] }

/** Outside the component: the React Compiler skips a function with a choice
 * inside a `try`. */
async function readOnce(load: LoadNews, id: string): Promise<Read> {
  try {
    const news = await load(id)
    return news ? { state: 'done', news } : { state: 'failed' }
  } catch (error) {
    reportFailure({ operation: 'page', error })
    return { state: 'failed' }
  }
}

export function TitleNews({
  id,
  load = readNews,
}: {
  /** The film's. */
  id: string
  load?: LoadNews
}) {
  const [read, setRead] = useState<Read>({ state: 'closed' })
  const open = async () => {
    if (read.state === 'loading' || read.state === 'done') return
    setRead({ state: 'loading' })
    setRead(await readOnce(load, id))
  }
  return (
    <FoldRow
      id="noticias"
      summary={TITLE_NEWS.title}
      onOpen={() => void open()}
    >
      <div className="pb-3">
        <NewsBody read={read} />
      </div>
    </FoldRow>
  )
}

function NewsBody({ read }: { read: Read }) {
  if (read.state === 'done' && read.news.length > 0)
    return <Headlines news={read.news} />
  return (
    <p role="status" className="text-body-m text-fg-2">
      {read.state === 'done' ? (
        TITLE_NEWS.none
      ) : read.state === 'failed' ? (
        TITLE_NEWS.failed
      ) : (
        <PendingLine label={TITLE_NEWS.loading} width="16rem" />
      )}
    </p>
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
        <Logo color="black" className="theme-light-only" />
        <Logo color="white" className="theme-dark-only" />
      </AppLink>
    </div>
  )
}

const Logo = ({
  color,
  className,
}: {
  color: 'black' | 'white'
  className: string
}) => (
  <img
    src={`/brand/powered-by-guardian-${color}.png`}
    alt={TITLE_NEWS.logo}
    lang="en"
    width={140}
    height={45}
    className={className}
  />
)
