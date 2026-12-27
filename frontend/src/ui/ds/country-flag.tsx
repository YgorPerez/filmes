import { countryMark } from '@filmes/finder/country-flags'
import { useState } from 'react'
import { cx } from './cx'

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
  /** As wide as what holds it. */
  card: {
    box: 'aspect-3/2 w-full',
    mark: 'aspect-3/2 w-full',
    text: 'text-display',
  },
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
  const [failed, setFailed] = useState<string>()
  const { box, mark: codeBox, text } = SIZES[size]
  if (mark.flag && mark.flag !== failed)
    return (
      <img
        src={`/flags/${mark.flag}.svg`}
        alt=""
        loading="lazy"
        decoding="async"
        onError={() => setFailed(mark.flag)}
        // An error before hydration fires no onError: read it on mount.
        ref={(img) => {
          if (img?.complete && !img.naturalWidth) setFailed(mark.flag)
        }}
        className={cx('shrink-0 object-cover', frame(size), box)}
      />
    )
  return (
    <span
      aria-hidden
      className={cx(
        'inline-flex shrink-0 items-center justify-center bg-sunken tracking-normal text-fg-2',
        frame(size),
        codeBox,
        text,
      )}
    >
      {mark.code}
    </span>
  )
}
