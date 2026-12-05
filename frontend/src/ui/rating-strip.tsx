import { useEffect, useRef } from 'react'
import { GALLERY_RATING } from './gallery-rating.copy'
import { buttonVariants } from './kit/button-variants'

// The 1–10 strip of the Galeria's rating mode (#569): the Nota of the film
// the Dono tapped, "Vi, sem nota" and "Não vi". While it is open the
// digits rate (1 to 9, and 0 for 10) and Esc closes it, unless the focus
// is in a field. A piece of its own, so the per-Session "Quem já viu?"
// grid (#543) can take it.

/** A digit key's Nota: 1 to 9, and 0 for 10. */
const digitRating = (key: string) =>
  /^[0-9]$/.test(key) ? (key === '0' ? 10 : Number(key)) : null

const inField = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  target.closest('input, select, textarea') !== null

/** The digits and Esc while the strip is open. */
function useKeys(onRate: (n: number) => void, onClose: () => void) {
  useEffect(() => {
    const listen = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return
      if (inField(event.target)) return
      if (event.key === 'Escape') return onClose()
      const rating = digitRating(event.key)
      if (rating === null) return
      event.preventDefault()
      onRate(rating)
    }
    document.addEventListener('keydown', listen)
    return () => document.removeEventListener('keydown', listen)
  }, [onRate, onClose])
}

/** The film's title and Fechar. */
function Head({ title, onClose }: { title: string; onClose: () => void }) {
  return (
    <div className="flex items-center justify-between gap-md">
      <p className="line-clamp-1 font-display text-meta-strong">{title}</p>
      <button
        type="button"
        onClick={onClose}
        className={buttonVariants({ variant: 'link' })}
      >
        {GALLERY_RATING.close}
      </button>
    </div>
  )
}

/** The ten Notas, the one in the draft pressed. */
function Digits({
  value,
  onRate,
}: {
  value?: number | 'seen'
  onRate: (rating: number) => void
}) {
  return (
    <div className="grid grid-cols-5 gap-xs min-[560px]:grid-cols-10">
      {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
        <button
          key={n}
          type="button"
          aria-label={GALLERY_RATING.ratingOf(n)}
          aria-pressed={value === n}
          onClick={() => onRate(n)}
          className={buttonVariants({
            variant: 'option',
            className: 'px-0 tabular-nums',
          })}
        >
          {n}
        </button>
      ))}
    </div>
  )
}

export function RatingStrip({
  title,
  value,
  onRate,
  onSeen,
  onSkip,
  onClose,
}: {
  /** The film's title, as its poster says it. */
  title: string
  /** What the draft holds for the film already. */
  value?: number | 'seen'
  onRate: (rating: number) => void
  onSeen: () => void
  onSkip: () => void
  onClose: () => void
}) {
  const group = useRef<HTMLDivElement>(null)
  useKeys(onRate, onClose)
  // The parent gives each film a strip of its own (`key`): it takes the
  // focus as it opens.
  useEffect(() => group.current?.focus(), [])
  return (
    <div
      ref={group}
      role="group"
      tabIndex={-1}
      aria-label={GALLERY_RATING.strip(title)}
      className="flex flex-col gap-sm outline-none"
    >
      <Head title={title} onClose={onClose} />
      <Digits value={value} onRate={onRate} />
      <div className="flex flex-wrap gap-xs">
        <button
          type="button"
          aria-pressed={value === 'seen'}
          onClick={onSeen}
          className={buttonVariants({ variant: 'option' })}
        >
          {GALLERY_RATING.seen}
        </button>
        <button
          type="button"
          onClick={onSkip}
          className={buttonVariants({ variant: 'option' })}
        >
          {GALLERY_RATING.notSeen}
        </button>
      </div>
    </div>
  )
}
