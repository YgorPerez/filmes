import { AppLink } from '#/ui/app-link'
import type { ContentNote, ContentNotes } from '@filmes/engine'
import { useState } from 'react'
import type { LoadContentNotes } from './content-notes-loader'
import { CONTENT_NOTES } from './content-notes.copy'
import { FoldRow } from './kit/fold-row'
import { PendingLine } from './kit/pending-line'

// A film's Notas de conteúdo (#639), from Does the Dog Die: what it has,
// what it has not behind a fold, the unclear themes left out, and the
// site's credit as it came. The topic is quoted as the site wrote it, next
// to the Portuguese label. Catalog facts only: no one's taste.
// `ContentNotesSection` loads them when it first opens (a network source).

/** The yes and the no themes; nothing at all when every one is unclear. */
export function ContentNotesList({ notes }: { notes: ContentNotes }) {
  const has = notes.notes.filter((note) => note.state === 'yes')
  const hasNot = notes.notes.filter((note) => note.state === 'no')
  if (has.length === 0 && hasNot.length === 0) return null
  return (
    <div className="flex flex-col gap-sm">
      {has.length > 0 && (
        <>
          <p className="font-display text-label text-ink-2 uppercase">
            {CONTENT_NOTES.has}
          </p>
          <NoteItems notes={has} name={CONTENT_NOTES.has} />
        </>
      )}
      {hasNot.length > 0 && (
        <FoldRow summary={CONTENT_NOTES.hasNotFold(hasNot.length)}>
          <NoteItems notes={hasNot} name={CONTENT_NOTES.hasNot} />
        </FoldRow>
      )}
      {notes.source && (
        <p className="text-meta text-ink-2">
          <AppLink
            href="https://www.doesthedogdie.com"
            target="_blank"
            rel="noopener noreferrer"
            lang="en"
            className="underline"
          >
            {notes.source.attribution}
          </AppLink>
        </p>
      )}
    </div>
  )
}

function NoteItems({
  notes,
  name,
}: {
  notes: readonly ContentNote[]
  name: string
}) {
  return (
    <ul aria-label={name} className="flex flex-col gap-xs">
      {notes.map((note) => (
        <li key={note.label} className="text-evidence">
          {note.label}{' '}
          <span lang="en" className="text-ink-2">
            “{note.topic}”
          </span>{' '}
          <span className="text-meta text-ink-2">
            · {CONTENT_NOTES.votes(note.yes, note.no)}
          </span>
        </li>
      ))}
    </ul>
  )
}

type Loaded =
  | { state: 'idle' | 'loading' | 'failed' }
  | { state: 'done'; notes: ContentNotes }

/** The fold "Notas de conteúdo": loads the film's notes when it first
 * opens, then keeps them. */
export function ContentNotesSection({
  film,
  load,
}: {
  film: string
  load: LoadContentNotes
}) {
  const [loaded, setLoaded] = useState<Loaded>({ state: 'idle' })
  const open = () => {
    if (loaded.state !== 'idle' && loaded.state !== 'failed') return
    setLoaded({ state: 'loading' })
    load(film).then(
      (notes) =>
        setLoaded(notes ? { state: 'done', notes } : { state: 'failed' }),
      () => setLoaded({ state: 'failed' }),
    )
  }
  return (
    <FoldRow summary={CONTENT_NOTES.title} onOpen={open}>
      <SectionBody loaded={loaded} />
    </FoldRow>
  )
}

function SectionBody({ loaded }: { loaded: Loaded }) {
  if (loaded.state === 'done') {
    const { notes } = loaded
    const clear = notes.notes.some((note) => note.state !== 'unclear')
    if (clear) return <ContentNotesList notes={notes} />
    return (
      <p className="text-meta text-ink-2">
        {notes.line ?? notes.warnings[0] ?? CONTENT_NOTES.nothingClear}
      </p>
    )
  }
  return (
    <p role="status" className="text-meta text-ink-2">
      {loaded.state === 'failed' ? (
        CONTENT_NOTES.failed
      ) : (
        <PendingLine label={CONTENT_NOTES.loading} />
      )}
    </p>
  )
}
