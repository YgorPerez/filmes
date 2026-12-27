import { useEffect, useEffectEvent } from 'react'
import {
  ABOUT,
  LEGAL_PAGES,
  UPDATE_STATE,
  type UpdateState,
} from '@filmes/finder/about-words'
import { TV_GUIDE, tvGuidePath } from '@filmes/finder/tv-guide'
import { RELEASE_NOTES, SITE_VERSION } from '@filmes/finder/release-notes'
import { shortDate, YOU_BACK } from './dates'
import { Button } from './ds/button'
import { cx } from './ds/cx'
import { LinkList } from './ds/link-list'
import { Icon } from './ds/icons'
import { Logo } from './ds/logo'
import { PageHeader } from './ds/page-header'
import { BESIDE, COLUMN, LEVEL } from './ds/page-title'
import { InstallSection } from './install-sheet'
import { useUpdate } from './updates'

// Sobre o Finder (#2945, map #2937 D19): the version and its update, the news
// by date, the app download where it applies, and the legal pages. The app's
// is `packages/finder/about-parts.tsx`, with the same words and news.

const LEGAL = LEGAL_PAGES.map(({ path, label }) => ({ href: path, label }))

const TV_ROW = [
  { href: tvGuidePath(), label: TV_GUIDE.title, hint: TV_GUIDE.open },
]

type Update = {
  state: UpdateState
  message: string
  busy: boolean
  check: () => void
  update: () => void
}

function VersionCard({ state, message, busy, check, update }: Update) {
  const ready = state === 'ready'
  return (
    <section
      aria-label="Versão"
      className="flex flex-col gap-4 rounded-md border border-line bg-raised p-4"
    >
      <div className="flex items-center gap-4">
        <Logo variant="mark" height={44} />
        <div className="min-w-0 flex-1">
          <h2 className="text-title-m">{ABOUT.version(SITE_VERSION)}</h2>
          <p
            role="status"
            className={`flex items-center gap-1 text-body-m ${ready ? 'text-fg' : 'text-fg-2'}`}
          >
            {state === 'current' && (
              <Icon name="check" size={16} className="shrink-0 text-ok" />
            )}
            {UPDATE_STATE[state]}
          </p>
        </div>
        {!ready && (
          <Button
            variant="secondary"
            disabled={state === 'checking' || state === 'preparing'}
            onClick={check}
          >
            {ABOUT.check}
          </Button>
        )}
      </div>
      {ready && (
        <Button variant="primary" size="lg" disabled={busy} onClick={update}>
          {ABOUT.update}
        </Button>
      )}
      <p role="status" className="text-body-m empty:hidden">
        {message}
      </p>
      <p className="border-t border-line pt-3 text-caption text-fg-2">
        {ABOUT.build(import.meta.env.FINDER_BUILD ?? 'dev')}
      </p>
    </section>
  )
}

/** The news by date, one open at a time, the latest from the start. */
function News() {
  return (
    <section aria-labelledby="novidades" className="flex flex-col gap-group">
      <h2 id="novidades" className="text-title-m">
        {ABOUT.news}
      </h2>
      <div className="overflow-hidden rounded-md border border-line bg-raised">
        {RELEASE_NOTES.map(({ date, title, notes }, index) => (
          <details
            key={date}
            name="novidades"
            open={index === 0}
            className="group not-first:border-t not-first:border-line"
          >
            <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 px-4 py-2.5 transition-[background-color] duration-(--duration-state) hover:bg-sunken focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-ink [&::-webkit-details-marker]:hidden">
              <span className="min-w-0 flex-1">
                <span className="block text-title-s">{title}</span>
                <time
                  dateTime={date}
                  className="mt-0.5 block text-caption text-fg-2"
                >
                  {shortDate(date)}
                </time>
              </span>
              <Icon
                name="chevronDown"
                size={20}
                className="shrink-0 text-fg-2 transition-[rotate] duration-(--duration-state) group-open:rotate-180 motion-reduce:transition-none"
              />
            </summary>
            <ul className="flex list-disc flex-col gap-1.5 pr-4 pb-4 pl-8 text-body-m text-pretty text-fg-2">
              {notes.map((note) => (
                <li key={note}>{note}</li>
              ))}
            </ul>
          </details>
        ))}
      </div>
    </section>
  )
}

/** The page as it shows; `AboutPage` runs it. */
export function AboutView(update: Update) {
  return (
    <main className="bg-canvas font-ui text-fg">
      <div
        className={cx(
          'mx-auto max-w-page px-gutter pt-2 min-[900px]:max-w-wide min-[900px]:pt-6',
          BESIDE,
        )}
      >
        <div className={COLUMN}>
          <PageHeader title={ABOUT.title} back={YOU_BACK} />
          <VersionCard {...update} />
        </div>
        <div className={cx(COLUMN, LEVEL)}>
          <News />
          <InstallSection />
          <LinkList items={TV_ROW} />
          <section aria-labelledby="legal" className="flex flex-col gap-group">
            <h2 id="legal" className="text-title-m">
              {ABOUT.legal}
            </h2>
            <LinkList items={LEGAL} />
          </section>
        </div>
      </div>
    </main>
  )
}

/** The page, which asks for an update as it opens. */
export function AboutPage() {
  const update = useUpdate()
  const ask = useEffectEvent(() => update.check())
  useEffect(() => ask(), [])
  return <AboutView {...update} />
}
