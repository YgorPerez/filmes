import {
  meanStars,
  meanStarsLabel,
  predictedLabel,
  STAR_SCALE,
  starsLabel,
  starsText,
} from '@filmes/finder/stars'
import { cx } from './cx'
import { Icon } from './icons'

/** A Nota as every screen writes it: the star and "4,5", in the text's size. `predicted` is the app's, in amber, and
 * says so to a screen reader; with `forYou`, on the screen too ("★ 4,5 pra você"). */
export function Stars({
  rating,
  predicted = false,
  confidence,
  who,
  forYou = false,
  mean = false,
  className,
}: {
  /** 1 to 10, as stored or predicted. */
  rating: number
  /** A mean of Notas, which keeps its decimal: "3,8". */
  mean?: boolean
  predicted?: boolean
  /** How sure a Nota prevista is, 0 to 1, to the screen reader. */
  confidence?: number | null
  /** Whose Nota prevista it is, to the screen reader; hers by default. */
  who?: string
  forYou?: boolean
  className?: string
}) {
  return (
    <span
      className={cx(
        'inline-flex items-center gap-1 whitespace-nowrap tabular-nums',
        predicted && 'text-mark-ink',
        className,
      )}
    >
      <Icon
        name="star"
        filled
        className={cx('size-[1.05em] shrink-0', !predicted && 'text-brand-ink')}
      />
      {/* On the baseline of the line it is written in. */}
      <span aria-hidden="true" className="self-baseline">
        {mean ? meanStars(rating) : starsText(rating)}
        {forYou && ` ${STAR_SCALE.forYou}`}
      </span>
      <span className="sr-only">
        {predicted
          ? predictedLabel({ value: rating, confidence, who })
          : mean
            ? meanStarsLabel(rating)
            : starsLabel(rating)}
      </span>
    </span>
  )
}
