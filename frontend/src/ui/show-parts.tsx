import { useQuery } from '@tanstack/react-query'
import { lazy, Suspense, useState } from 'react'
import { PART_WORDS } from '@filmes/finder/show-parts'
import type { ShowDone } from '#/content/person-action'
import { Button } from './ds/button'
import { usePageClient } from './page-client'
import { showPartsQuery } from './show-parts-query'

// The Partes of an anime (#4189), under a button beside its Temporadas: what the anime sites call each stretch of its
// Episódios. A part opens on what she does with it: go to its Episódios, mark them all, give it a Nota. They come after
// the page, since the map may ask TMDB, and a show with none, or whose parts did not come, has no button. While an anime
// of several Temporadas waits, which most often has parts, the button's place is kept so the cards under it stay.

const PartsDialog = lazy(() => import('./show-parts-dialog'))

type Marked = Extract<ShowDone, { kind: 'marked' }>

export type PartsProps = {
  show: string
  /** How many Temporadas it has. */
  seasons: number
  person: string
  viewerName?: string
  watched: ReadonlySet<string>
  /** Her last marking, which the part it was of takes back. */
  done?: Marked
  /** Takes her to an Episódio's card. */
  go: (episode: string) => void
}

export function ShowParts(props: PartsProps) {
  const { show, person } = props
  const { data, isPending } = useQuery(
    showPartsQuery(show, person),
    usePageClient(),
  )
  // After the first open, keep the sheet mounted through close and focus restoration.
  const [open, setOpen] = useState<boolean>()
  if (isPending && props.seasons > 1)
    return (
      <Button
        type="button"
        variant="secondary"
        className="invisible min-h-12 self-start"
        disabled
      >
        {PART_WORDS.title}
      </Button>
    )
  if (!data || data.parts.length === 0) return null
  const close = () => setOpen(false)
  return (
    <>
      <Button
        type="button"
        variant="secondary"
        className="min-h-12 self-start"
        aria-haspopup="dialog"
        aria-expanded={open ?? false}
        onClick={() => setOpen(true)}
      >
        {PART_WORDS.title}
      </Button>
      {open !== undefined && (
        <Suspense fallback={null}>
          <PartsDialog
            {...props}
            parts={data.parts}
            open={open}
            close={close}
          />
        </Suspense>
      )}
    </>
  )
}
