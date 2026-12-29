import type { ReactNode } from 'react'
import {
  MARK_SHORT,
  MARK_WORDS,
  type EpisodeMark,
} from '@filmes/finder/episode-marks'
import { Button } from './ds/button'
import { Icon } from './ds/icons'
import { OptionsSheet } from './ds/card-menu'

// An episode's ⋯ and its sheet (#2977, map #2937 D24): the whole synopsis,
// Vi até aqui with its undo, the download and her own file. The ⋯ stands
// beside the name; where one action alone applies, that action stands there.

/** The place of `MarkAction`: beside the name, or in the sheet, which is
 * where the question before a batch is asked. */
export type MarkPlace = {
  compact: boolean
  asking: boolean
  ask: (asking: boolean) => void
}

export function EpisodeMenuButton({
  label,
  open,
  show,
}: {
  label: string
  open: boolean
  show: () => void
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-haspopup="dialog"
      aria-expanded={open}
      className="-mt-2.5 -me-2.5 inline-flex size-control shrink-0 cursor-pointer items-center justify-center rounded-full text-fg-2 transition-colors duration-(--duration-state) hover:bg-sunken hover:text-fg focus-visible:outline-2 focus-visible:outline-brand-ink"
      onClick={show}
    >
      <Icon name="more" size={22} />
    </button>
  )
}

/** It stays in the page once it opened: her own file plays from in here. */
export function EpisodeSheet({
  name,
  synopsis,
  open,
  close,
  children,
}: {
  name: string
  synopsis?: ReactNode
  open: boolean
  close: () => void
  children: ReactNode
}) {
  return (
    <OptionsSheet open={open} onClose={close} title={name}>
      {synopsis && <p className="pb-1 text-body-m text-fg">{synopsis}</p>}
      {children}
    </OptionsSheet>
  )
}

/** The one button that marks up to an episode and takes it back. Without
 * `onPress` it submits the form it is in. */
export function MarkAction({
  at,
  state,
  label,
  question,
  words,
  onPress,
}: {
  at: MarkPlace
  state: EpisodeMark
  /** What it says, when it is not up to an episode. */
  words?: Record<EpisodeMark, string>
  label: string
  /** Asked first: the mark takes in more than this episode. */
  question?: string
  onPress?: () => void
}) {
  const asks = at.asking && !at.compact && state === 'mark' && question
  const type = onPress ? 'button' : 'submit'
  const wide = 'min-h-12 w-full'
  if (asks)
    return (
      <div className="flex flex-col gap-2 rounded-md bg-sunken p-3">
        <p role="status" className="text-body-m">
          {question}
        </p>
        <Button type={type} className={wide} onClick={onPress}>
          Confirmar
        </Button>
        <Button
          type="button"
          variant="quiet"
          className={wide}
          onClick={() => at.ask(false)}
        >
          Cancelar
        </Button>
      </div>
    )
  return (
    <Button
      type={type}
      variant={at.compact ? 'quiet' : 'secondary'}
      className={at.compact ? '-mt-2.5 -me-2 shrink-0' : wide}
      disabled={state === 'saving'}
      aria-label={state === 'saving' ? undefined : label}
      onClick={onPress}
    >
      {(words ?? (at.compact ? MARK_SHORT : MARK_WORDS))[state]}
    </Button>
  )
}
