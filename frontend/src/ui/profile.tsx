import type { ReactNode } from 'react'
import type { DiaryEntryJson, PublicProfile } from '@filmes/engine'
import { publicStatsPath } from '#/content/paths'
import { diaryEntryPath } from '#/content/reaction-form'
import type { EntryCounts } from '#/platform/profile'
import { shortDate } from './dates'
import { DiaryEntryMeta, DiaryEntryWriteup } from './diary-entry-text'
import { Icon } from './kit/icon'
import type { MorePages } from './kit/more-button'
import { PageHead } from './kit/page-head'
import { PagedList } from './kit/paged-list'
import { Notice } from './kit/status'
import { PROFILE } from './profile.copy'
import { PUBLIC_STATS } from './public-stats.copy'

// `/u/<handle>` (#594, map #459): a Pessoa's Perfil, open to anyone. Her
// name, since when she is here, what she has in numbers, then her Diário
// newest first, growing as it scrolls (#895): each entry with the day she
// watched it (or that she does not remember), her Nota, whether she saw it
// again and her Resenha, folded when it has a Spoiler; the title opens the
// entry's page, with its Curtidas and comments, counted under it (#602).
// What the engine gives is already what the visitor may see (the
// Visibilidade). Who follows her and whom she follows link to their
// lists, and the follow button (#599) sits under the numbers; Moderação
// (#604) puts the notice of a hidden Perfil under the name and Denunciar
// and Bloquear after the follow button. Her Listas (#596) come before the Diário, which goes on
// as far as she wrote. Her Estatísticas (#627) are the last of the numbers.
// An empty section does not show: with no Lista and no Diário entry, one
// line says so instead of two empty blocks (#929).

/** Her Diário on the pages read so far (#895). */
export type ProfileDiary = {
  entries: readonly DiaryEntryJson[]
  /** Whether a page comes after the last one read. */
  more: boolean
  /** The Curtidas and comments of each public entry, by id (#602). */
  counts?: Readonly<Record<string, EntryCounts>>
}

export function ProfileScreen({
  profile,
  diary,
  follow,
  notice,
  moderation,
  lists,
  more,
}: {
  profile: PublicProfile
  diary: ProfileDiary
  /** The next page of her Diário; none, it holds what it has. */
  more?: MorePages
  /** The follow button (#599), for a logged-in Pessoa on another's Perfil. */
  follow?: ReactNode
  /** What an admin's Oculto and the last Moderação form say (#604). */
  notice?: ReactNode
  /** Denunciar and Bloquear (#604). */
  moderation?: ReactNode
  /** Her Listas (#596); none when she has none to show. */
  lists?: ReactNode
}) {
  const { counts } = PROFILE
  return (
    <main className="mx-auto flex w-full max-w-[720px] flex-col gap-3xl px-2xl py-3xl">
      <header className="flex flex-col gap-lg">
        <PageHead
          title={profile.name}
          lead={PROFILE.memberSince(shortDate(profile.memberSince))}
        />
        {!profile.public && <Notice>{PROFILE.closed}</Notice>}
        {notice}
        <ul
          aria-label={counts.label}
          className="flex flex-wrap gap-x-xl gap-y-xs text-meta text-ink-2 tabular-nums"
        >
          <li>{counts.diary(profile.counts.diary)}</li>
          <li>{counts.lists(profile.counts.lists)}</li>
          <li>
            <a
              href={`/u/${profile.handle}/seguidores`}
              className="tap-target text-ink-2 underline underline-offset-3"
            >
              {counts.followers(profile.counts.followers)}
            </a>
          </li>
          <li>
            <a
              href={`/u/${profile.handle}/seguindo`}
              className="tap-target text-ink-2 underline underline-offset-3"
            >
              {counts.following(profile.counts.following)}
            </a>
          </li>
          <li>
            <a
              href={publicStatsPath(profile.handle)}
              className="tap-target text-ink-2 underline underline-offset-3"
            >
              {PUBLIC_STATS.link}
            </a>
          </li>
        </ul>
        {follow}
        {moderation}
      </header>
      {lists}
      {diary.entries.length > 0 ? (
        <Diary handle={profile.handle} diary={diary} more={more} />
      ) : (
        lists === undefined && (
          <p className="text-ink-2">{PROFILE.nothingYet}</p>
        )
      )}
    </main>
  )
}

/** An entry before it is measured: its title and lines. */
const ENTRY_ROW = 110

function Diary({
  handle,
  diary,
  more,
}: {
  handle: string
  diary: ProfileDiary
  more?: MorePages
}) {
  return (
    <section aria-labelledby="diario" className="flex flex-col gap-lg">
      <h2 id="diario" className="font-display text-title">
        {PROFILE.diary.title}
      </h2>
      <PagedList
        items={diary.entries}
        keyOf={(entry) => entry.id}
        itemId={(entry) => `diario-${entry.id}`}
        label={PROFILE.diary.title}
        itemClassName="flex scroll-mt-3xl flex-col gap-xs border-t border-rule py-lg"
        estimateRow={ENTRY_ROW}
        more={more}
        hasMore={diary.more}
        words={PROFILE.diary.pages}
        renderItem={(entry) => (
          <Entry
            handle={handle}
            entry={entry}
            counts={diary.counts?.[entry.id]}
          />
        )}
      />
    </section>
  )
}

function Entry({
  handle,
  entry,
  counts,
}: {
  handle: string
  entry: DiaryEntryJson
  counts?: EntryCounts
}) {
  return (
    <>
      <h3 className="font-display text-row-title text-balance">
        <a
          href={diaryEntryPath(handle, entry.id)}
          className="tap-target underline-offset-3 hover:underline"
        >
          {entry.title}
        </a>
      </h3>
      <DiaryEntryMeta entry={entry} />
      <DiaryEntryWriteup entry={entry} />
      {counts && (counts.hearts > 0 || counts.comments > 0) && (
        <p className="flex items-center gap-xs text-meta text-ink-2 tabular-nums">
          <Icon name="heart" className="size-4" />
          {PROFILE.diary.reactions(counts.hearts, counts.comments)}
        </p>
      )}
    </>
  )
}
