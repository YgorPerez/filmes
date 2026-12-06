import type { ReactNode } from 'react'
import type { DiaryEntryJson, PublicProfile } from '@filmes/engine'
import { shortDate } from './dates'
import { buttonVariants } from './kit/button-variants'
import { PageHead } from './kit/page-head'
import { Notice } from './kit/status'
import { PROFILE } from './profile.copy'

// `/u/<handle>` (#594, map #459): a Pessoa's Perfil, open to anyone. Her
// name, since when she is here, what she has in numbers, then her Diário
// newest first, a page at a time: each entry with the day she watched it
// (or that she does not remember), her Nota, whether she saw it again and
// her Resenha, folded when it has a Spoiler. What the engine gives is
// already what the visitor may see (the Visibilidade). Who follows her and
// whom she follows link to their lists, and the follow button (#599) sits
// under the numbers; Moderação (#604) puts the notice of a hidden Perfil
// under the name and Denunciar and Bloquear after the follow button. Her
// Listas (#596) wait in a slot after the Diário.

/** A page of her Diário, as the route has it. */
export type ProfileDiary = {
  page: number
  pages: number
  entries: readonly DiaryEntryJson[]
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
            <Entry key={entry.id} entry={entry} />
          ))}
        </ol>
      )}
      {diary.pages > 1 && <Pages handle={handle} diary={diary} />}
    </section>
  )
}

function Entry({ entry }: { entry: DiaryEntryJson }) {
  const { diary } = PROFILE
  return (
    <li
      id={`diario-${entry.id}`}
      className="flex scroll-mt-3xl flex-col gap-xs border-t border-rule py-lg"
    >
      <h3 className="font-display text-row-title text-balance">
        {entry.title}
      </h3>
      <p className="flex flex-wrap gap-x-md text-meta text-ink-2 tabular-nums">
        <span>
          {entry.watched === null ? diary.forgotten : shortDate(entry.watched)}
        </span>
        {entry.rating !== null && (
          <span aria-label={diary.ratingLabel(entry.rating)}>
            {diary.rating(entry.rating)}
          </span>
        )}
        {entry.rewatched && <span>{diary.rewatched}</span>}
      </p>
      {entry.writeup !== null &&
        (entry.spoiler ? (
          <details className="text-evidence">
            <summary className="min-h-touch cursor-pointer content-center text-ink-2 underline underline-offset-3">
              {diary.spoiler}
            </summary>
            <Writeup text={entry.writeup} />
          </details>
        ) : (
          <Writeup text={entry.writeup} />
        ))}
    </li>
  )
}

/** The Resenha, a paragraph per blank line. */
function Writeup({ text }: { text: string }) {
  return (
    <div className="flex flex-col gap-sm text-evidence text-pretty break-words whitespace-pre-line">
      {text.split(/\n\s*\n/).map((part, index) => (
        // The paragraphs never move: their place is their key.
        <p key={`${index}-${part.length}`}>{part}</p>
      ))}
    </div>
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
