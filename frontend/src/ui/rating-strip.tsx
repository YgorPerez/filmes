import { SessionButton } from './session-button'
import { useEffect, useId, useRef, type RefObject } from 'react'
import { digitRating, GALLERY_RATING } from './gallery-query'
import { SheetHeader } from './ds/sheet-header'
import { StarScale } from './ds/star-scale'

// The strip of stars of the Galeria's rating mode (#569, #2964): the Nota of the film
// the Dono tapped, and "Não vi". Seen is said with a Nota (#1542): "Vi,
// sem nota" and "Já vi, mas reveria" are only the swipe's. While it is open
// 1 to 5 give that many stars, the arrows walk the halves and Esc closes it, unless the focus
// is in a field. It is a dialog (#1558), named by its heading, "Nota de"
// and the film (#1600), and closing it gives the focus back to the poster. A piece of its own, so the per-Session "Quem já viu?"
// grid (#543) can take it.

const inField = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  target.closest('input, select, textarea') !== null

const ARROWS = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']

/** The digits and Esc while the strip is open, and an arrow from its
 * heading onto the stars, whose own keys go on from there. */
function useKeys(
  strip: RefObject<HTMLDialogElement | null>,
  onRate: (n: number) => void,
  onClose: () => void,
) {
  useEffect(() => {
    const listen = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return
      if (inField(event.target)) return
      if (event.key === 'Escape') return onClose()
      if (ARROWS.includes(event.key) && event.target === strip.current) {
        event.preventDefault()
        strip.current
          ?.querySelector<HTMLElement>('.star-half[tabindex="0"]')
          ?.focus()
        return
      }
      const rating = digitRating(event.key)
      if (rating === null) return
      event.preventDefault()
      onRate(rating)
    }
    document.addEventListener('keydown', listen)
    return () => document.removeEventListener('keydown', listen)
  }, [strip, onRate, onClose])
}

/** The film's title, the dialog's heading and name (#1600), in the
 * sheets' own header (#1650): the handle, then the ✕ at the start. Pulled
 * out to the foot bar's edges, where a sheet's header sits. */
function Head({
  id,
  title,
  onClose,
}: {
  id: string
  title: string
  onClose: () => void
}) {
  return (
    <div className="-mx-3 -mt-2">
      <SheetHeader
        heading={id}
        closeLabel={GALLERY_RATING.close}
        onClose={onClose}
        title={
          <>
            <span className="sr-only">{GALLERY_RATING.stripLead} </span>
            {title}
          </>
        }
      />
    </div>
  )
}

/** The parent gives each film a strip of its own (`key`): it takes the
 * focus as it opens, without scrolling: on a bar stuck to the foot of the
 * screen, the browser scrolled to where the bar would be without sticking,
 * and the page jumped down (#968). A dialog (#1558): as it closes, the
 * focus goes back to what opened it (the poster, or its Já vi), when that
 * is still on the page and the focus was in the strip, or nowhere. */
function useFocusOnOpen() {
  const group = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const opener =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null
    const strip = group.current
    strip?.focus({ preventScroll: true })
    return () => {
      const now = document.activeElement
      const lost = now === null || now === document.body || strip?.contains(now)
      if (lost && opener?.isConnected) opener.focus({ preventScroll: true })
    }
  }, [])
  return group
}

/** A button of the row under the stars. */
function Option({
  label,
  pressed,
  onClick,
}: {
  label: string
  pressed?: boolean
  onClick: () => void
}) {
  return (
    <SessionButton
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      variant="option"
    >
      {label}
    </SessionButton>
  )
}

/** Rating mode's "Vi sem nota" and "Não vi", under the stars (#1977). */
function SeenOptions({
  value,
  onSeen,
  onSkip,
}: {
  value?: number | 'seen'
  onSeen?: () => void
  onSkip?: () => void
}) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {onSeen && (
        <Option
          label={GALLERY_RATING.seenNoRating}
          pressed={value === 'seen'}
          onClick={onSeen}
        />
      )}
      {onSkip && <Option label={GALLERY_RATING.notSeen} onClick={onSkip} />}
    </div>
  )
}

export function RatingStrip({
  title,
  value,
  onRate,
  onSeen,
  onSkip,
  onDetails,
  onClose,
}: {
  /** The film's title, as its poster says it. */
  title: string
  /** What the draft holds for the film already. */
  value?: number | 'seen'
  onRate: (rating: number) => void
  /** "Vi sem nota", in the rating mode (#1977). */
  onSeen?: () => void
  /** "Não vi", in the rating mode. */
  onSkip?: () => void
  /** Opens this film's full sheet from Dar notas. */
  onDetails?: () => void
  onClose: () => void
}) {
  const group = useFocusOnOpen()
  const heading = useId()
  useKeys(group, onRate, onClose)
  return (
    // Open in place, not modal: the strip sits on the poster or the bar
    // (#1558), so the browser's dialog box styles are undone.
    <dialog
      open
      ref={group}
      tabIndex={-1}
      aria-labelledby={heading}
      className="static m-0 flex w-full max-w-none flex-col gap-2 border-0 bg-transparent p-0 text-inherit outline-none"
    >
      <Head id={heading} title={title} onClose={onClose} />
      <StarScale
        showLabel={false}
        value={value === 'seen' ? null : value}
        onRate={onRate}
      />
      {(onSeen ?? onSkip) && (
        <SeenOptions value={value} onSeen={onSeen} onSkip={onSkip} />
      )}
      {onDetails && (
        <SessionButton type="button" variant="option" onClick={onDetails}>
          Ver detalhes
        </SessionButton>
      )}
    </dialog>
  )
}
