import { Button, IconButton } from './ds/button'
import { PlayIcon } from './ds/icons'

/** The next episode, over the picture once the credits start or the episode
 * ends. In a small picture, as on an upright phone, it is one line at the
 * foot: the whole card hid the video and its controls (#3166). `seconds` is
 * what is left of the countdown, 0 with none. */
export function NextEpisodeCard({
  code,
  title,
  seconds,
  onPlay,
  onCancel,
  onClose,
}: {
  code: string
  title: string
  seconds: number
  onPlay: () => void
  onCancel: () => void
  onClose: () => void
}) {
  const running = seconds > 0
  return (
    <div className="flex items-center gap-2 rounded-md border border-line bg-raised py-1 pr-1 pl-3 @lg:flex-wrap @lg:gap-3 @lg:p-4">
      <p
        role="status"
        className="flex min-w-0 flex-1 flex-col @lg:flex-none @lg:basis-full @lg:pr-12"
      >
        <span className="truncate text-caption text-fg-2">
          <span className="sr-only @lg:not-sr-only">
            Próximo episódio{running ? ' em ' + seconds + ' s' : ''}
          </span>
          <span aria-hidden className="@lg:hidden">
            {running ? 'Em ' + seconds + ' s' : 'Próximo'}
          </span>
        </span>
        <span className="truncate text-control-m @lg:text-title-s @lg:whitespace-normal">
          {code} · {title}
        </span>
      </p>
      <Button onClick={onPlay} className="shrink-0">
        <PlayIcon />
        <span>
          Reproduzir<span className="sr-only @lg:not-sr-only"> agora</span>
          <span className="sr-only"> {code}</span>
        </span>
      </Button>
      {running && (
        <Button
          variant="secondary"
          onClick={onCancel}
          className="hidden shrink-0 @lg:inline-flex"
        >
          Cancelar
        </Button>
      )}
      <IconButton
        icon="close"
        label={running ? 'Cancelar' : 'Fechar'}
        onClick={running ? onCancel : onClose}
        className={
          running
            ? 'shrink-0 @lg:hidden'
            : 'shrink-0 @lg:absolute @lg:top-2 @lg:right-2'
        }
      />
    </div>
  )
}
