import type { DiaryEntryJson, PublicCommentJson } from '@filmes/engine'
import type { ReactNode } from 'react'
import { diaryEntryPath, type ReactionAnswer } from '#/content/reaction-form'
import type { ReactionsData } from '#/platform/reactions'
import { shortDate } from './dates'
import { DiaryEntryMeta, DiaryEntryWriteup } from './diary-entry-text'
import { Notice } from './ds/notice'
import { SkeletonText } from './ds/skeleton'
import { PROFILE } from './profile.copy'
import { Reactions } from './reactions'
import { REACTIONS } from './reactions.copy'
import { SocialPage } from './social-page'

// `/u/<handle>/diario/<id>` (#602, map #459; on the design system in
// #993): one entry of her Diário, open to whoever sees her Perfil. The way
// back to her Perfil ("Diário de Ana"), the film, the day, the Nota and
// the Resenha (a Spoiler folded), then its Curtidas and comments. Her own
// private entry shows to her alone, with nothing to heart or comment; an
// Oculto one, to her and the admins with the notice.

export function DiaryEntryScreen({
  author,
  entry,
  reactions,
  answer,
  editing,
  moderation,
  notice,
}: {
  author: { readonly handle: string; readonly name: string }
  entry: DiaryEntryJson
  /** Null for a private entry, which takes none. */
  reactions: ReactionsData | null
  answer?: ReactionAnswer
  editing?: string
  moderation?: (comment: PublicCommentJson) => ReactNode
  /** What the last Moderação form said. */
  notice?: ReactNode
}) {
  return (
    <SocialPage
      title={entry.title}
      lead={<DiaryEntryMeta entry={entry} />}
      back={{
        href: `/u/${encodeURIComponent(author.handle)}#diario-${entry.id}`,
        label: `${PROFILE.entry.of} ${author.name}`,
      }}
    >
      <article className="flex flex-col gap-4">
        {entry.hidden && (
          <Notice tone="alert">
            {REACTIONS.hidden(shortDate(entry.hidden.on), entry.hidden.reason)}
          </Notice>
        )}
        {entry.visibility === 'private' && (
          <Notice>{PROFILE.entry.private}</Notice>
        )}
        <DiaryEntryWriteup entry={entry} />
      </article>
      {reactions && (
        <Reactions
          data={reactions}
          back={diaryEntryPath(author.handle, entry.id)}
          answer={answer}
          editing={editing}
          moderation={moderation}
          notice={notice}
        />
      )}
    </SocialPage>
  )
}

/** An entry while it loads: the title, its line and the Resenha. */
export function DiaryEntrySkeleton() {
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
