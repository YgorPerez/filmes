import type { HistoryDay, PublicCommentJson } from '@filmes/engine'
import type { ReactNode } from 'react'
import {
  historyWatchPath,
  watchPagePath,
  type ReactionAnswer,
} from '#/content/reaction-form'
import type { ReactionsData } from '#/platform/reactions'
import { shortDate } from './dates'
import { Notice } from './ds/notice'
import { FEED } from './social-labels'
import { PROFILE } from './social-labels'
import { Reactions } from './reactions'
import { REACTIONS } from './reaction-text'
import { SocialPage } from './social-page'

// `/u/<handle>/historico/<kind>.<day>` (#1747, map #1740): one import day of
// her Histórico, the films one import brought for one day watched ("Olga viu
// 3 filmes em 12 mar 2023 pelo Letterboxd"), each with her Nota and a link
// to its own page, then the day's Curtidas and comments. With her Histórico
// off the Perfil, it shows to her alone, with nothing to heart or comment;
// an Oculto one, to her and the admins with the notice.

export function HistoryDayScreen({
  author,
  day,
  reactions,
  answer,
  editing,
  moderation,
  notice,
}: {
  author: { readonly handle: string; readonly name: string }
  day: HistoryDay
  /** Null for a private day, which takes none. */
  reactions: ReactionsData | null
  answer?: ReactionAnswer
  editing?: string
  moderation?: (comment: PublicCommentJson) => ReactNode
  /** What the last Moderação form said. */
  notice?: ReactNode
}) {
  const source = FEED.sources[day.source.kind] ?? FEED.otherSource
  const when =
    day.day === null
      ? PROFILE.importDay.entered(shortDate(day.recorded))
      : FEED.on(shortDate(day.day))
  return (
    <SocialPage
      title={FEED.watchedMany(author.name, day.watches.length)}
      lead={
        <span className="tabular-nums">
          {when} {FEED.via(source)}
        </span>
      }
      back={{
        href: `/u/${encodeURIComponent(author.handle)}#historico`,
        label: `${PROFILE.entry.of} ${author.name}`,
      }}
    >
      <article className="flex flex-col gap-4">
        {day.hidden && (
          <Notice tone="alert">
            {REACTIONS.hidden(shortDate(day.hidden.on), day.hidden.reason)}
          </Notice>
        )}
        {day.visibility === 'private' && (
          <Notice>{PROFILE.importDay.private}</Notice>
        )}
        <ul className="flex flex-col gap-1">
          {day.watches.map((watch) => (
            <li key={watch.id} className="flex items-baseline gap-2">
              <a
                href={watchPagePath(author.handle, watch)}
                className="tap-target text-body-m text-fg underline-offset-3 hover:underline"
              >
                {watch.title}
              </a>
              {watch.year !== null && (
                <span className="text-caption text-fg-2 tabular-nums">
                  {watch.year}
                </span>
              )}
              {watch.rating !== null && (
                <span
                  aria-label={FEED.ratingLabel(watch.rating)}
                  className="text-caption text-fg-2 tabular-nums"
                >
                  {FEED.rating(watch.rating)}
                </span>
              )}
            </li>
          ))}
        </ul>
      </article>
      {reactions && (
        <Reactions
          data={reactions}
          back={historyWatchPath(author.handle, day.id)}
          answer={answer}
          editing={editing}
          moderation={moderation}
          notice={notice}
        />
      )}
    </SocialPage>
  )
}
