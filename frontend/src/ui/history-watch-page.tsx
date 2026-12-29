import { titleLine } from '@filmes/finder/title-card'
import type { HistoryItem, PublicCommentJson } from '@filmes/engine'
import type { ReactNode } from 'react'
import { watchPagePath } from '#/content/person-action'
import { type ReactionAnswer } from '#/content/reaction-search'
import type { ReactionsData } from '#/platform/lists'
import { shortDate } from './dates'
import { WatchText } from './history-watch-text'
import { WatchMeta } from './watch-meta'
import { Notice } from './ds/notice'
import { SkeletonText } from './ds/skeleton'
import { PROFILE, REACTIONS } from './social-labels'
import { Reactions } from './profile'
import { SocialPage } from './feed'
import { filmPath } from '#/content/paths'
import { Poster } from './ds/poster'

// `/u/<handle>/historico/<id>` (#602, map #459, #1743; on the design system in #993): one watch of her Histórico, open to
// whoever sees her Perfil. The way back to her Perfil ("Histórico de Ana"), the film (its poster and title open its page for
// whoever is logged in, #1039), the day, the Nota and what she thought (a Spoiler folded), then its Curtidas and comments.
// Since #1978 the header is a small poster beside the title, the day and the Nota, and the Resenha follows it at once.
// Her own private watch shows to her alone, with nothing to heart or comment; an Oculto one, to her and the admins with the
// notice.

/** The watch's own words, with the notices about who sees it. */
function WatchBody({ watch }: { watch: HistoryItem }) {
  if (!watch.hidden && watch.visibility !== 'private' && watch.text === null)
    return null
  return (
    <article className="flex flex-col gap-4">
      {watch.hidden && (
        <Notice tone="alert">
          {REACTIONS.hidden(shortDate(watch.hidden.on), watch.hidden.reason)}
        </Notice>
      )}
      {watch.visibility === 'private' && (
        <Notice>{PROFILE.entry.private}</Notice>
      )}
      <WatchText watch={watch} />
    </article>
  )
}

export function HistoryWatchScreen({
  author,
  watch,
  cover = null,
  linked = false,
  reactions,
  answer,
  editing,
  moderation,
  notice,
}: {
  author: { readonly handle: string; readonly name: string }
  watch: HistoryItem
  /** The film's poster. */
  cover?: string | null
  /** The film's page is open to whoever looks: she is logged in. */
  linked?: boolean
  /** Null for a private watch, which takes none. */
  reactions: ReactionsData | null
  answer?: ReactionAnswer
  editing?: string
  moderation?: (comment: PublicCommentJson) => ReactNode
  /** What the last Moderação form said. */
  notice?: ReactNode
}) {
  return (
    <SocialPage
      poster={<EntryCover watch={watch} cover={cover} linked={linked} />}
      title={<EntryTitle watch={watch} linked={linked} />}
      lead={<WatchMeta watch={watch} noDay={PROFILE.watch.forgotten} />}
      back={{
        href: `/u/${encodeURIComponent(author.handle)}#historico`,
        label: `${PROFILE.entry.of} ${author.name}`,
      }}
    >
      <WatchBody watch={watch} />
      {reactions && (
        <Reactions
          compact
          data={reactions}
          back={watchPagePath(author.handle, watch)}
          answer={answer}
          editing={editing}
          moderation={moderation}
          notice={notice}
        />
      )}
    </SocialPage>
  )
}

/** The film's title, a link to its page for whoever is logged in. */
function EntryTitle({
  watch,
  linked,
}: {
  watch: HistoryItem
  linked: boolean
}) {
  if (!linked) return titleLine(watch)
  return (
    <a
      href={filmPath(watch.film)}
      className="rounded-sm text-fg no-underline underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-brand-ink"
    >
      {titleLine(watch)}
    </a>
  )
}

/** The film's poster, a link to its page too when the title is one. */
function EntryCover({
  watch,
  cover,
  linked,
}: {
  watch: HistoryItem
  cover: string | null
  linked: boolean
}) {
  const poster = (
    <Poster
      src={cover}
      title={watch.title}
      sizes="72px"
      priority
      className="w-18 shrink-0"
    />
  )
  if (!linked) return poster
  return (
    // The title beside it is the link a screen reader hears.
    <a
      href={filmPath(watch.film)}
      tabIndex={-1}
      aria-hidden="true"
      className="shrink-0"
    >
      {poster}
    </a>
  )
}

/** An watch while it loads: the title, its line and the Resenha. */
export function HistoryWatchSkeleton() {
  return (
    <SocialPage title={<SkeletonText width="65%" />} busy>
      <div className="flex flex-col">
        <SkeletonText width="30%" className="text-caption" />
        <SkeletonText width="95%" />
        <SkeletonText width="90%" />
        <SkeletonText width="70%" />
      </div>
    </SocialPage>
  )
}
