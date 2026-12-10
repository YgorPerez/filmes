import type { MouseEvent } from 'react'
import { diaryHref } from '#/content/diary-form'
import { diaryEntryPath } from '#/content/reaction-form'
import { filmPath } from '#/content/releases-address'
import { DIARY } from './diary.copy'
import { DiaryEntryForm, type DiaryEntryValues } from './diary-entry-form'
import { shortDate } from './dates'
import { buttonClass } from './ds/button-class'
import type { MorePages } from './kit/more-button'
import { PagedList } from './kit/paged-list'
import { ITEM_ROW, ItemBody, Meta } from './person-parts'
import { SpoilerFold } from './kit/spoiler-fold'

// Her Diário (#593): the entries, newest first, each with its day, its
// Nota, whether it was a Revisão and whether only she sees it, then the
// Resenha, folded behind "Mostrar spoiler" when it has one. The title opens
// the film's page (#1039). Editar opens
// the entry's form in its place. The list grows as it scrolls (#895): the
// next page comes as its end nears the screen, "Mais entradas" asks for it
// by hand, and Editar keeps the pages read (`onEdit`).

export type DiaryListEntry = DiaryEntryValues & { readonly film: string }

/** An entry before it is measured: its lines and the buttons. */
const ENTRY_ROW = 96

const entryId = (entry: DiaryListEntry) => `entrada-${entry.id}`

const WORDS = {
  more: DIARY.more,
  loading: DIARY.loadingMore,
  failed: DIARY.moreFailed,
  retry: DIARY.retry,
}

export function DiaryList({
  entries,
  total,
  editing,
  handle,
  more,
  onEdit,
}: {
  entries: readonly DiaryListEntry[]
  /** Her entries on every page. */
  total: number
  /** The entry whose form is open. */
  editing?: string
  /** Her slug: a public entry links to its page (#602). */
  handle?: string
  /** The next page; none, the list holds what it has. */
  more?: MorePages
  /** Opens an entry's form without leaving the page, so the pages read
   * stay; none, Editar is a plain link. */
  onEdit?: (id: string) => void
}) {
  if (entries.length === 0) return <p className="text-ink-2">{DIARY.empty}</p>
  return (
    <PagedList
      items={entries}
      keyOf={(entry) => entry.id}
      itemId={entryId}
      label={DIARY.listTitle}
      itemClassName={ITEM_ROW}
      estimateRow={ENTRY_ROW}
      more={more}
      hasMore={entries.length < total}
      words={WORDS}
      renderItem={(entry) =>
        entry.id === editing ? (
          <ItemBody>
            <h3 className="font-display text-field-label">
              {DIARY.editing(entry.title)}
            </h3>
            <DiaryEntryForm entry={entry} cancelTo={diaryHref({})} />
          </ItemBody>
        ) : (
          <Entry entry={entry} handle={handle} onEdit={onEdit} />
        )
      }
    />
  )
}

function Entry({
  entry,
  handle,
  onEdit,
}: {
  entry: DiaryListEntry
  handle?: string
  onEdit?: (id: string) => void
}) {
  const edit = (event: MouseEvent<HTMLAnchorElement>) => {
    if (onEdit === undefined) return
    event.preventDefault()
    onEdit(entry.id)
  }
  return (
    <ItemBody
      actions={
        <>
          {handle !== undefined && entry.visibility === 'public' && (
            <a
              href={diaryEntryPath(handle, entry.id)}
              aria-label={DIARY.openLabel(entry.title)}
              className={buttonClass({ variant: 'secondary' })}
            >
              {DIARY.open}
            </a>
          )}
          <a
            href={diaryHref({ editing: entry.id })}
            onClick={edit}
            aria-label={DIARY.editLabel(entry.title)}
            className={buttonClass({ variant: 'secondary' })}
          >
            {DIARY.edit}
          </a>
        </>
      }
    >
      <a
        href={filmPath(entry.film)}
        className="self-start font-semibold text-fg underline decoration-line-strong underline-offset-4 hover:decoration-fg"
      >
        {entry.title}
      </a>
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
    </ItemBody>
  )
}

/** The Resenha; with a Spoiler, behind "Mostrar spoiler". */
function Writeup({ text, spoiler }: { text: string; spoiler: boolean }) {
  const body = (
    <p className="max-w-[60ch] pt-xs text-pretty whitespace-pre-line">{text}</p>
  )
  if (!spoiler) return body
  return (
    <SpoilerFold
      className="pt-xs"
      summaryClassName="flex min-h-touch list-none items-center text-link text-ink-2 underline underline-offset-3 [&::-webkit-details-marker]:hidden"
    >
      {body}
    </SpoilerFold>
  )
}
