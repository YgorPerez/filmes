import { DIARY_PAGE_SIZE, diaryHref } from '#/content/diary-form'
import { diaryEntryPath } from '#/content/reaction-form'
import { DIARY } from './diary.copy'
import { DiaryEntryForm, type DiaryEntryValues } from './diary-entry-form'
import { shortDate } from './dates'
import { buttonVariants } from './kit/button-variants'
import { Item, Items, Meta } from './person-parts'

// Her Diário (#593): the entries, newest first, each with its day, its
// Nota, whether it was a Revisão and whether only she sees it, then the
// Resenha, folded behind "Mostrar spoiler" when it has one. Editar opens
// the entry's form in its place; a long Diário goes by pages.

export type DiaryListEntry = DiaryEntryValues & { readonly film: string }

export function DiaryList({
  entries,
  total,
  page = 1,
  editing,
  handle,
}: {
  entries: readonly DiaryListEntry[]
  /** Her entries on every page. */
  total: number
  page?: number
  /** The entry whose form is open. */
  editing?: string
  /** Her slug: a public entry links to its page (#602). */
  handle?: string
}) {
  return (
    <div className="flex flex-col gap-xl">
      <Items empty={DIARY.empty}>
        {entries.map((entry) =>
          entry.id === editing ? (
            <Item key={entry.id} id={`entrada-${entry.id}`}>
              <h3 className="font-display text-field-label">
                {DIARY.editing(entry.title)}
              </h3>
              <DiaryEntryForm
                entry={entry}
                page={page}
                cancelTo={diaryHref({ page })}
              />
            </Item>
          ) : (
            <Entry key={entry.id} entry={entry} page={page} handle={handle} />
          ),
        )}
      </Items>
      <Pages page={page} total={total} />
    </div>
  )
}

function Entry({
  entry,
  page,
  handle,
}: {
  entry: DiaryListEntry
  page: number
  handle?: string
}) {
  return (
    <Item
      id={`entrada-${entry.id}`}
      actions={
        <>
          {handle !== undefined && entry.visibility === 'public' && (
            <a
              href={diaryEntryPath(handle, entry.id)}
              aria-label={DIARY.openLabel(entry.title)}
              className={buttonVariants({ variant: 'option' })}
            >
              {DIARY.open}
            </a>
          )}
          <a
            href={diaryHref({ page, editing: entry.id })}
            aria-label={DIARY.editLabel(entry.title)}
            className={buttonVariants({ variant: 'option' })}
          >
            {DIARY.edit}
          </a>
        </>
      }
    >
      <span className="font-semibold">{entry.title}</span>
      <Meta
        parts={[
          entry.watched === null
            ? DIARY.forgotten
            : DIARY.seenOn(shortDate(entry.watched)),
          entry.rating === null ? null : DIARY.rated(entry.rating),
          entry.rewatched ? DIARY.rewatch : null,
          entry.visibility === 'private' ? DIARY.privateTag : null,
        ]}
      />
      {entry.writeup !== null && (
        <Writeup text={entry.writeup} spoiler={entry.spoiler} />
      )}
    </Item>
  )
}

/** The Resenha; with a Spoiler, behind "Mostrar spoiler". */
function Writeup({ text, spoiler }: { text: string; spoiler: boolean }) {
  const body = (
    <p className="max-w-[60ch] pt-xs text-pretty whitespace-pre-line">{text}</p>
  )
  if (!spoiler) return body
  return (
    <details className="pt-xs">
      <summary className="flex min-h-touch cursor-pointer list-none items-center text-link text-ink-2 underline underline-offset-3 [&::-webkit-details-marker]:hidden">
        {DIARY.showSpoiler}
      </summary>
      {body}
    </details>
  )
}

/** Newer and older pages, when there is more than one. */
function Pages({ page, total }: { page: number; total: number }) {
  const last = Math.max(1, Math.ceil(total / DIARY_PAGE_SIZE))
  if (last === 1) return null
  const link = buttonVariants({ variant: 'option' })
  return (
    <nav
      aria-label={DIARY.pages(page, last)}
      className="flex flex-wrap items-center gap-sm"
    >
      {page > 1 && (
        <a href={diaryHref({ page: page - 1 })} className={link}>
          {DIARY.newer}
        </a>
      )}
      <span className="text-meta text-ink-2">{DIARY.pages(page, last)}</span>
      {page < last && (
        <a href={diaryHref({ page: page + 1 })} className={link}>
          {DIARY.older}
        </a>
      )}
    </nav>
  )
}
