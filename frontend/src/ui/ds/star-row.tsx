import { nearestHalf, starsLabel } from '@filmes/finder/stars'
import { cx } from './cx'
import { Icon } from './icons'

const STARS = [1, 2, 3, 4, 5]

/** Five stars in a row, 24px each. */
const Five = ({ filled = false }: { filled?: boolean }) =>
  STARS.map((star) => (
    <Icon key={star} name="star" filled={filled} className="size-6 shrink-0" />
  ))

/** A Nota drawn large, five stars with halves (#4536): on a card where the
 * Nota is the picture. A screen reader hears it in words. In a line of text
 * the Nota is `Stars`, and to give one, `StarScale`. */
export const StarRow = ({
  rating,
  className,
}: {
  /** 1 to 10, as stored. */
  rating: number
  className?: string
}) => (
  <span
    role="img"
    aria-label={starsLabel(rating)}
    className={cx(
      'relative inline-flex shrink-0 self-start text-line-strong',
      className,
    )}
  >
    <Five />
    {/* The same five, full, as far as the Nota goes. */}
    <span
      className="absolute inset-y-0 left-0 flex overflow-hidden text-brand-ink"
      style={{ width: `${nearestHalf(rating) * 10}%` }}
    >
      <Five filled />
    </span>
  </span>
)
