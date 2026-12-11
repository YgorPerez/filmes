import { useEffect, useRef, useState } from 'react'
import {
  GALLERY_PATH,
  galleryHref,
  type GallerySearch,
} from '#/content/gallery-search'
import { IconButton } from './ds/button'
import { TextField } from './ds/field'
import { GALLERY } from './gallery.copy'

// Explorar's search box (#1478): the title search over the grid. It adds
// to the filters on, and filters the grid as she types, a beat after the
// last key, in place (`go`, which replaces the address, so Back leaves
// Explorar instead of walking each letter). Before the JavaScript it is a
// GET form to Explorar that carries the filters on as hidden fields. The
// rating mode (#1508) sends it to its own page (`hrefOf`).

/** How long the grid waits after the last key. */
const TYPE_DELAY = 300

/** The query's fields but the title search, as the form's hidden inputs. */
function hiddenFields(
  search: GallerySearch,
  hrefOf: (next: GallerySearch) => string,
): [string, string][] {
  const { q: _q, ...rest } = search
  return [...new URLSearchParams(hrefOf(rest).split('?')[1] ?? '')]
}

/** The text in the box: hers while she types; the address's when it
 * changes from elsewhere (the kind's switch, "buscar sem os filtros"). */
function useBoxText(q: string) {
  const [text, setText] = useState(q)
  const [seen, setSeen] = useState(q)
  if (seen !== q) {
    setSeen(q)
    setText(q)
  }
  return [text, setText] as const
}

type GalleryTitleSearchProps = {
  search: GallerySearch
  /** Goes to the Galeria of `next`, in place of the address. */
  go?: (next: GallerySearch) => void
  /** The address of a query: the Galeria's, or the rating mode's. */
  hrefOf?: (next: GallerySearch) => string
}

export function GalleryTitleSearch({
  search,
  go,
  hrefOf = galleryHref,
}: GalleryTitleSearchProps) {
  const [text, setText] = useBoxText(search.q ?? '')
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  const send = (value: string) => {
    clearTimeout(timer.current)
    const { q: _q, ...rest } = search
    const q = value.trim()
    go?.(q === '' ? rest : { ...rest, q })
  }
  return (
    <form
      role="search"
      method="get"
      action={hrefOf({}).split('?')[0] ?? GALLERY_PATH}
      className="flex min-w-0 flex-1 items-end gap-1"
      onSubmit={
        go &&
        ((event) => {
          event.preventDefault()
          send(text)
        })
      }
    >
      {hiddenFields(search, hrefOf).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <div className="min-w-0 flex-1">
        <TextField
          type="search"
          name="q"
          icon="search"
          label={GALLERY.search}
          hideLabel
          placeholder={GALLERY.searchPlaceholder}
          autoComplete="off"
          enterKeyHint="search"
          value={text}
          onChange={(event) => {
            const value = event.target.value
            setText(value)
            clearTimeout(timer.current)
            timer.current = setTimeout(() => send(value), TYPE_DELAY)
          }}
          onKeyDown={(event) => {
            // Enter searches at once, without waiting for the pause.
            if (!go || event.key !== 'Enter') return
            event.preventDefault()
            send(event.currentTarget.value)
          }}
        />
      </div>
      {go && text !== '' && (
        <IconButton
          icon="close"
          label={GALLERY.clearSearch}
          onClick={() => {
            setText('')
            send('')
          }}
        />
      )}
    </form>
  )
}
