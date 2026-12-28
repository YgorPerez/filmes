import { countryMark } from '@filmes/finder/country-flags'
import { cx } from './cx'
import { useBrokenImage } from './use-broken-image'

// A country as its flag (#4516), from the set in `public/flags/`, or as its code when it has none. Each flag is a file of
// its own, loaded as it comes near the screen, so a page downloads only the ones it shows. The app's is
// `packages/finder/country-flag.tsx`; the languages' flags are another set (`language-flag.tsx`).

/** The flag's box, 3 by 2, the code's in its place and its letters. In a
 * line the code's grows, since three letters do not fit. */
const SIZES = {
  /** Beside a line of text. */
  row: {
    box: 'h-5 w-7.5',
    mark: 'h-5 min-w-7.5 px-1',
    text: 'text-overline',
  },
  /** In a grid, over the country's name. */
  tile: { box: 'h-10 w-15', mark: 'h-10 w-15', text: 'text-title-s' },
  /** The ground of a card that writes over its lower part and cuts it: the
   * code stands in the upper corner. */
  cover: {
    box: 'size-full',
    mark: 'size-full items-start justify-end p-2',
    text: 'text-title-l',
  },
} as const

const frame = (size: keyof typeof SIZES) =>
  size === 'cover' ? '' : 'rounded-xs border border-line'

/** Decoration, hidden from a screen reader: whoever shows it also writes the
 * country's name. */
export function CountryFlag({
  code,
  size = 'row',
}: {
  /** As the engine gives it: `US`, `SUHH`, `XWW`. */
  code: string
  size?: keyof typeof SIZES
}) {
  const mark = countryMark(code)
  const { broken, image, onError } = useBrokenImage(mark.flag)
  const { box, mark: codeBox, text } = SIZES[size]
  if (mark.flag && !broken)
    return (
      <img
        src={`/flags/${mark.flag}.svg`}
        alt=""
        loading="lazy"
        decoding="async"
        ref={image}
        onError={onError}
        className={cx('shrink-0 object-cover', frame(size), box)}
      />
    )
  return (
    <span
      aria-hidden
      className={cx(
        'inline-flex shrink-0 items-center justify-center bg-sunken text-fg-2',
        frame(size),
        codeBox,
        text,
      )}
      style={{ letterSpacing: 0 }}
    >
      {mark.code}
    </span>
  )
}
