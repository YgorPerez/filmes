import { useQuery } from '@tanstack/react-query'
import { reportFailure } from '@filmes/finder/failure-report'
import { useState } from 'react'
import { PART_WORDS } from '@filmes/finder/show-parts'
import type { ShowDone } from '#/content/person-action'
import { Button } from './ds/button'
import { onDemand } from './ds/on-demand'
import { usePageClient } from './page-client'
import { showPartsQuery } from './show-parts-query'

// The Partes of an anime (#4189), under a button beside its Temporadas: what the anime sites call each stretch of its
// Episódios. A part opens on what she does with it: go to its Episódios, mark them all, give it a Nota. They come after
// the page, since the map may ask TMDB, and a show with none, or whose parts did not come, has no button. While an anime
// of several Temporadas waits, which most often has parts, the button's place is kept so the cards under it stay.

const dialog = onDemand(
  async () => (await import('./show-parts-dialog')).default,
)
type DialogState = 'idle' | 'loading' | 'failed' | 'open' | 'closed'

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
  const [state, setState] = useState<DialogState>('idle')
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
  const open = async () => {
    if (state === 'loading') return
    if (!dialog.isLoaded()) {
      setState('loading')
      try {
        // Cache only a successful import so another press can retry.
        await dialog.preload()
      } catch {
        // The browser's error may contain the chunk URL.
        reportFailure({ operation: 'page', code: 'parts_dialog_load' })
        setState('failed')
        return
      }
    }
    setState('open')
  }
  return (
    <>
      <Button
        type="button"
        variant="secondary"
        className="min-h-12 self-start"
        aria-haspopup="dialog"
        aria-expanded={state === 'open'}
        aria-busy={state === 'loading'}
        onClick={open}
      >
        {PART_WORDS.title}
      </Button>
      {state === 'failed' && (
        <p role="alert" className="text-caption">
          Não foi possível abrir as partes. Toque em Partes para tentar de novo.
        </p>
      )}
      {(state === 'open' || state === 'closed') &&
        dialog.draw(
          true,
          {
            ...props,
            parts: data.parts,
            open: state === 'open',
            close: () => setState('closed'),
          },
          null,
        )}
    </>
  )
}
