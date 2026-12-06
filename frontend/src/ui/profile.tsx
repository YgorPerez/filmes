import type { ReactNode } from 'react'
import type { DiaryEntryJson, PublicProfile } from '@filmes/engine'
import { publicStatsPath } from '#/content/paths'
import { diaryEntryPath } from '#/content/reaction-form'
import type { EntryCounts } from '#/platform/profile'
import { shortDate } from './dates'
import { DiaryEntryMeta, DiaryEntryWriteup } from './diary-entry-text'
import { Icon } from './kit/icon'
import { buttonVariants } from './kit/button-variants'
import { PageHead } from './kit/page-head'
import { Notice } from './kit/status'
import { PROFILE } from './profile.copy'
import { PUBLIC_STATS } from './public-stats.copy'

// `/u/<handle>` (#594, map #459): a Pessoa's Perfil, open to anyone. Her
// name, since when she is here, what she has in numbers, then her Diário
// newest first, a page at a time: each entry with the day she watched it
// (or that she does not remember), her Nota, whether she saw it again and
// her Resenha, folded when it has a Spoiler; the title opens the entry's
// page, with its Curtidas and comments, counted under it (#602). What the
// engine gives is already what the visitor may see (the Visibilidade). Who
// follows her and whom she follows link to their lists, and the follow
// button (#599) sits under the numbers; Moderação (#604) puts the notice of
// a hidden Perfil under the name and Denunciar and Bloquear after the
// follow button. Her Listas (#596) come after the Diário. Her
// Estatísticas (#627) are the last of the numbers.

/** A page of her Diário, as the route has it. */
export type ProfileDiary = {
  page: number
  pages: number
  entries: readonly DiaryEntryJson[]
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
}: {
  profile: PublicProfile
  diary: ProfileDiary
  /** The follow button (#599), for a logged-in Pessoa on another's Perfil. */
  follow?: ReactNode
  /** What an admin's Oculto and the last Moderação form say (#604). */
  notice?: ReactNode
  /** Denunciar and Bloquear (#604). */
  moderation?: ReactNode
  /** Her public Listas, once #596 lands. */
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
              className="text-ink-2 underline underline-offset-3"
            >
              {counts.followers(profile.counts.followers)}
            </a>
          </li>
          <li>
            <a
              href={`/u/${profile.handle}/seguindo`}
              className="text-ink-2 underline underline-offset-3"
            >
              {counts.following(profile.counts.following)}
            </a>
          </li>
          <li>
            <a
              href={publicStatsPath(profile.handle)}
              className="text-ink-2 underline underline-offset-3"
            >
              {PUBLIC_STATS.link}
            </a>
          </li>
        </ul>
        {follow}
        {moderation}
      </header>
      <Diary handle={profile.handle} diary={diary} />
      {lists}
    </main>
  )
}

function Diary({ handle, diary }: { handle: string; diary: ProfileDiary }) {
  return (
    <section aria-labelledby="diario" className="flex flex-col gap-lg">
      <h2 id="diario" className="font-display text-title">
        {PROFILE.diary.title}
      </h2>
      {diary.entries.length === 0 ? (
        <p className="text-ink-2">{PROFILE.diary.empty}</p>
      ) : (
        <ol className="flex flex-col">
          {diary.entries.map((entry) => (
            <Entry
              key={entry.id}
              handle={handle}
              entry={entry}
              counts={diary.counts?.[entry.id]}
            />
          ))}
        </ol>
      )}
      {diary.pages > 1 && <Pages handle={handle} diary={diary} />}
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
    <li
      id={`diario-${entry.id}`}
      className="flex scroll-mt-3xl flex-col gap-xs border-t border-rule py-lg"
    >
      <h3 className="font-display text-row-title text-balance">
        <a
          href={diaryEntryPath(handle, entry.id)}
          className="underline-offset-3 hover:underline"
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
    </li>
  )
}

function Pages({ handle, diary }: { handle: string; diary: ProfileDiary }) {
  const { page, pages } = diary
  const at = (n: number) => `/u/${handle}${n === 1 ? '' : `?pagina=${n}`}`
  const link = buttonVariants({ variant: 'option' })
  return (
    <nav
      aria-label={PROFILE.diary.pages}
      className="flex flex-wrap items-center gap-md"
    >
      {page > 1 && (
        <a href={at(page - 1)} rel="prev" className={link}>
          {PROFILE.diary.newer}
        </a>
      )}
      <span className="text-meta text-ink-2 tabular-nums">
        {PROFILE.diary.page(page, pages)}
      </span>
      {page < pages && (
        <a href={at(page + 1)} rel="next" className={link}>
          {PROFILE.diary.older}
        </a>
      )}
    </nav>
  )
}
