import { AppLink, FormButton } from './ds/button'
import { formButtonClass } from './ds/button-class'
import { useState } from 'react'
import { PlayIcon, InlineIcon } from './ds/icons'

// The film's trailer played in place (#636): a button, "Ver o trailer", that only when tapped swaps in YouTube's
// player from the nocookie host, playing at once (the tap is the gesture). Nothing of YouTube loads before it: no
// thumbnail, no script. Fechar or Esc takes the player out and gives the focus back to the button; Esc there never
// closes the sheet around it. "Abrir no YouTube" stays as a small link. Where no frame may load (`inPlace` false: the
// MCP Apps view) or the address is not a YouTube video, it is that link only.

const TRAILER = {
  /** The button that loads the player. */
  play: 'Ver o trailer',
  /** Its name, for a screen reader: the film's. */
  playLabel: (title: string) => `Ver o trailer de ${title}`,
  /** The player's frame, for a screen reader. */
  frame: (title: string) => `Trailer de ${title}`,
  close: 'Fechar o trailer',
  closeLabel: (title: string) => `Fechar o trailer de ${title}`,
  /** The small link out, beside the button and the player. */
  youtube: 'Abrir no YouTube',
} as const

const EMBED = 'https://www.youtube-nocookie.com/embed/'

const ID = /^[\w-]+$/u

/** The video of a YouTube watch link (the engine's, #289); `null` for any other address. */
function youtubeId(trailer: string): string | null {
  let url: URL
  try {
    url = new URL(trailer)
  } catch {
    return null
  }
  const id = url.searchParams.get('v')
  return /(^|\.)youtube\.com$/u.test(url.hostname) && id && ID.test(id)
    ? id
    : null
}

function YoutubeLink({ trailer }: { trailer: string }) {
  return (
    <AppLink
      href={trailer}
      target="_blank"
      rel="noopener noreferrer"
      className={formButtonClass({ variant: 'link' })}
    >
      {TRAILER.youtube}
    </AppLink>
  )
}

type TrailerPlayerProps = {
  /** The YouTube watch link. */
  trailer: string
  /** The film's title, which the button and the player name. */
  title: string
  inPlace?: boolean
}

export function TrailerPlayer({
  trailer,
  title,
  inPlace = true,
}: TrailerPlayerProps) {
  const [playing, setPlaying] = useState(false)
  // Closing gives the focus back to the button, never on the first render.
  const [closed, setClosed] = useState(false)
  const id = inPlace ? youtubeId(trailer) : null
  if (id === null) return <YoutubeLink trailer={trailer} />
  const close = () => {
    setPlaying(false)
    setClosed(true)
  }
  if (!playing)
    return (
      <div className="flex flex-wrap items-center gap-x-3">
        <FormButton
          type="button"
          aria-label={TRAILER.playLabel(title)}
          ref={(button) => {
            if (closed) button?.focus()
          }}
          onClick={() => setPlaying(true)}
          variant="option"
        >
          <PlayIcon />
          {TRAILER.play}
        </FormButton>
        <YoutubeLink trailer={trailer} />
      </div>
    )
  return (
    <PlayingTrailer id={id} title={title} trailer={trailer} close={close} />
  )
}

function PlayingTrailer({
  id,
  title,
  trailer,
  close,
}: TrailerPlayerProps & { id: string; close: () => void }) {
  return (
    <div
      className="flex flex-col gap-1.5"
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return
        event.preventDefault()
        event.stopPropagation()
        close()
      }}
    >
      <iframe
        src={`${EMBED}${id}?autoplay=1`}
        title={TRAILER.frame(title)}
        allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
        allowFullScreen
        // YouTube refuses to play an embed that sends no referrer.
        referrerPolicy="strict-origin-when-cross-origin"
        data-theme="dark"
        className="aspect-video w-full rounded-md border-0 bg-canvas"
      />
      <div className="flex flex-wrap items-center gap-x-3">
        <FormButton
          type="button"
          aria-label={TRAILER.closeLabel(title)}
          ref={(button) => button?.focus()}
          onClick={close}
          variant="option"
        >
          <InlineIcon name="close" className="size-[18px]" />
          {TRAILER.close}
        </FormButton>
        <YoutubeLink trailer={trailer} />
      </div>
    </div>
  )
}
