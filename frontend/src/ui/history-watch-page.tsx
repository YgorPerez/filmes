import type { HistoryItem, PublicCommentJson } from '@filmes/engine'
import type { ReactNode } from 'react'
import { watchPagePath, type ReactionAnswer } from '#/content/reaction-form'
import type { ReactionsData } from '#/platform/reactions'
import { shortDate } from './dates'
import { WatchMeta, WatchText } from './history-watch-text'
import { Notice } from './ds/notice'
import { SkeletonText } from './ds/skeleton'
import { PROFILE } from './social-labels'
import { Reactions } from './reactions'
import { REACTIONS } from './reaction-text'
import { SocialPage } from './social-page'
import { filmPath } from '#/content/releases-address'
import { Poster } from './ds/poster'

// `/u/<handle>/historico/<id>` (#602, map #459, #1743; on the design system in
// #993): one watch of her Histórico, open to whoever sees her Perfil. The way
// back to her Perfil ("Histórico de Ana"), the film (its poster and title
// open its page for whoever is logged in, #1039), the day, the Nota and
// what she thought (a Spoiler folded), then its Curtidas and comments. Her own
// private watch shows to her alone, with nothing to heart or comment; an
// Oculto one, to her and the admins with the notice.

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
      title={<EntryTitle watch={watch} linked={linked} />}
      lead={<WatchMeta watch={watch} />}
      back={{
        href: `/u/${encodeURIComponent(author.handle)}#historico`,
        label: `${PROFILE.entry.of} ${author.name}`,
      }}
    >
      {cover && <EntryCover watch={watch} cover={cover} linked={linked} />}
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
      {reactions && (
        <Reactions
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
  if (!linked) return watch.title
  return (
    <a
      href={filmPath(watch.film)}
      className="text-fg underline decoration-line-strong underline-offset-4 hover:decoration-fg"
    >
      {watch.title}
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
  cover: string
  linked: boolean
}) {
  if (!linked)
    return (
      <Poster
        src={cover}
        title={watch.title}
        sizes="160px"
        priority
        className="w-28 min-[560px]:w-40"
      />
    )
  return (
    // The title above is the link a screen reader hears.
    <a
      href={filmPath(watch.film)}
      tabIndex={-1}
      aria-hidden="true"
      className="block w-28 min-[560px]:w-40"
    >
      <Poster src={cover} title={watch.title} sizes="160px" priority />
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
