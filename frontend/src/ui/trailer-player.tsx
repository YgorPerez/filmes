import { youtubeId } from '@filmes/finder/youtube'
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
    <PlayingVideo
      link={trailer}
      name={TRAILER.frame(title)}
      closeWords={TRAILER.close}
      closeLabel={TRAILER.closeLabel(title)}
      close={close}
    />
  )
}

/** Tells `hide` when `box` goes out of the page with its tab or its fold,
 * where YouTube's player would go on, heard and not seen. */
function onceHidden(box: HTMLElement, hide: () => void) {
  const fold = box.closest('details')
  fold?.addEventListener('toggle', hide)
  const size = new ResizeObserver(() => {
    if (box.offsetWidth === 0) hide()
  })
  size.observe(box)
  return () => {
    fold?.removeEventListener('toggle', hide)
    size.disconnect()
  }
}

/** The player of one video, the trailer or another of the title's (#3838),
 * and what closes it. */
export function PlayingVideo({
  link,
  name,
  closeWords,
  closeLabel,
  close,
}: {
  /** The YouTube watch link. */
  link: string
  /** The frame's name, for a screen reader. */
  name: string
  closeWords: string
  /** The button's name, for a screen reader: the video's too. */
  closeLabel: string
  close: () => void
}) {
  return (
    <div
      className="flex flex-col gap-1.5"
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return
        event.preventDefault()
        event.stopPropagation()
        close()
      }}
      ref={(box) => {
        if (box) return onceHidden(box, close)
      }}
    >
      <iframe
        src={`${EMBED}${youtubeId(link)}?autoplay=1`}
        title={name}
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
          aria-label={closeLabel}
          ref={(button) => button?.focus()}
          onClick={close}
          variant="option"
        >
          <InlineIcon name="close" className="size-[18px]" />
          {closeWords}
        </FormButton>
        <YoutubeLink trailer={link} />
      </div>
    </div>
  )
}
