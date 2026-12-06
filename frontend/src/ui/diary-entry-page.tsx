import type { DiaryEntryJson, PublicCommentJson } from '@filmes/engine'
import type { ReactNode } from 'react'
import { diaryEntryPath, type ReactionAnswer } from '#/content/reaction-form'
import type { ReactionsData } from '#/platform/reactions'
import { shortDate } from './dates'
import { DiaryEntryMeta, DiaryEntryWriteup } from './diary-entry-text'
import { Notice } from './kit/status'
import { PROFILE } from './profile.copy'
import { Reactions } from './reactions'
import { REACTIONS } from './reactions.copy'

// `/u/<handle>/diario/<id>` (#602, map #459): one entry of her Diário,
// open to whoever sees her Perfil. The film, whose entry it is, the day,
// the Nota and the Resenha (a Spoiler folded), then its Curtidas and
// comments. Her own private entry shows to her alone, with nothing to
// heart or comment; an Oculto one, to her and the admins with the notice.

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
    <main className="mx-auto flex w-full max-w-[720px] flex-col gap-3xl px-2xl py-3xl">
      <article className="flex flex-col gap-lg">
        <header className="flex flex-col gap-xs">
          <p className="text-meta text-ink-2">
            {PROFILE.entry.of}{' '}
            <a
              href={`/u/${encodeURIComponent(author.handle)}`}
              className="font-semibold text-ink underline underline-offset-3"
            >
              {author.name}
            </a>
          </p>
          <h1 className="font-display text-page-title text-balance">
            {entry.title}
          </h1>
          <DiaryEntryMeta entry={entry} />
        </header>
        {entry.hidden && (
          <Notice>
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
    </main>
  )
}
