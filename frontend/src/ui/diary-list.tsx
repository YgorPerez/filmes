import { AppLink } from '#/ui/app-link'
import type { MouseEvent } from 'react'
import { diaryHref } from '#/content/diary-form'
import { diaryEntryPath } from '#/content/reaction-form'
import { filmPath } from '#/content/releases-address'
import { DIARY } from './diary.copy'
import { DiaryEntryForm, type DiaryEntryValues } from './diary-entry-form'
import { shortDate } from './dates'
import { MENU_ROW } from './ds/menu-row'
import type { MorePages } from './kit/more-button'
import { PagedList } from './kit/paged-list'
import { ITEM_ROW, ItemBody, Meta } from './person-parts'
import { SpoilerFold } from './kit/spoiler-fold'
import { RowMenu } from './kit/row-menu'

// Her Diário (#593): the entries, newest first, each with its day, its
// Nota, whether it was a Revisão and whether only she sees it, then the
// Resenha, folded behind "Mostrar spoiler" when it has one. The title opens
// the film's page (#1039) and stretches over the row, so the row is the
// link (#1368); Editar, and "Curtidas e comentários" of a public entry,
// wait behind the row's ⋯ (`RowMenu`), never two buttons on every row.
// Editar opens the entry's form in its place. The list grows as it scrolls (#895): the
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
      itemClassName={`${ITEM_ROW} relative`}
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
        <RowMenu label={DIARY.menuLabel(entry.title)}>
          <AppLink
            href={diaryHref({ editing: entry.id })}
            onClick={edit}
            aria-label={DIARY.editLabel(entry.title)}
            className={MENU_ROW}
          >
            {DIARY.edit}
          </AppLink>
          {handle !== undefined && entry.visibility === 'public' && (
            <AppLink
              href={diaryEntryPath(handle, entry.id)}
              aria-label={DIARY.openLabel(entry.title)}
              className={MENU_ROW}
            >
              {DIARY.open}
            </AppLink>
          )}
        </RowMenu>
      }
    >
      <AppLink
        href={filmPath(entry.film)}
        className="self-start font-semibold text-fg underline decoration-line-strong underline-offset-4 after:absolute after:inset-0 hover:decoration-fg focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-brand-ink"
      >
        {entry.title}
      </AppLink>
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
  // Over the title's stretched link: the Resenha selects, the fold opens.
  const body = (
    <p className="relative z-10 max-w-[60ch] pt-xs text-pretty whitespace-pre-line">
      {text}
    </p>
  )
  if (!spoiler) return body
  return (
    <SpoilerFold
      className="relative z-10 pt-xs"
      summaryClassName="flex min-h-touch list-none items-center text-link text-ink-2 underline underline-offset-3 [&::-webkit-details-marker]:hidden"
    >
      {body}
    </SpoilerFold>
  )
}
