// The Finder mark (#1805): the ribbon-folded F, and the name beside it. Drawn inline, never an <img>, so the bars that
// show it on every page cost no request (#1806). The F keeps its velvet colours; the name takes the text colour, so it
// follows the theme. `public/brand/finder.svg` and `mark.svg` are the same drawing as files, for the icons.

/** The F's parts, in a 16 by 16 box: the stem, its shade, and the top and middle folds. The intro (`ui/intro.tsx`)
 * draws the same parts, one by one. */
export const MARK_STEM = 'M3 5 7 1V13L3 15Z'
export const MARK_SHADE = 'M3 5 7 1V7ZM3 10 7 7V12Z'
export const MARK_TOP = 'M3 5 7 1H15L13 5Z'
export const MARK_MIDDLE = 'M3 10 7 7H13L11.5 10Z'

/** The F, in a 16 by 16 box. */
function Mark() {
  return (
    <>
      <path className="fill-logo-front" d={MARK_STEM} />
      <path className="fill-logo-shade" fillOpacity=".35" d={MARK_SHADE} />
      <path className="fill-logo-fold" d={MARK_TOP + MARK_MIDDLE} />
    </>
  )
}

/** The name "Finder", in tenths of the 448 by 128 box of the whole mark: whole numbers, and relative steps where
 * shorter, keep these bytes, which every page loads, down (#1810). */
const NAME =
  'M1424 1050V267h460V420H1607V600h235V754H1607v296H1424zm536-685V225h164V365H1960zm0 685V449h164v601H1960zm271 0V449h140l10 75h6q17-29 39-49 22-20 49-30 28-9 63-9 52 0 85 19 32 20 48 59 16 39 16 98v438H2522V652q0-17-3-29-3-13-10-22-7-9-17-14-10-6-25-6-23 0-39 15-16 15-24 42-9 27-9 63v349H2231zm720 14q-60 0-101-35-41-34-60-105-20-71-20-180 0-107 20-175 19-68 58-101 40-32 98-32 33 0 57 9 25 9 43 27 18 18 30 42h7V225h165v825H3112l-11-74h-7q-18 39-54 63-35 25-89 25zm60-141q27 0 42-15 16-16 23-47 7-30 7-73V718q0-34-4-60-4-25-13-42-9-16-22-25-14-8-33-8-26 0-42 14-15 14-23 43-7 29-7 76v74q0 46 7 75 7 30 23 44 16 14 42 14zm570 141q-83 0-138-32-55-32-82-102-27-69-27-181 0-113 29-182 28-69 84-100 55-31 136-31 81 0 133 29 53 29 78 95 26 67 26 181v39H3503q0 55 8 90 7 36 24 53 17 18 47 18 19 0 33-7 14-6 23-19 9-12 13-32 4-20 5-47h163q0 58-15 101-16 42-45 70-30 28-75 42-44 15-103 15zm-77-372h146q0-36-3-62-4-26-12-42-8-16-21-22-13-7-32-7-27 0-44 14-17 14-25 44-8 29-9 75zm403 358V449h138l10 85h6q11-31 26-53 16-22 37-34 22-13 48-13 13 0 25 3 12 3 21 7V607h-55q-25 0-43 9-18 10-29 29-10 19-15 47-5 29-5 65v293H3907z'

export function Logo({
  markOnly = false,
  height = 32,
}: {
  markOnly?: boolean
  height?: number
}) {
  return markOnly ? (
    <svg
      role="img"
      aria-label="Finder"
      viewBox="0 0 16 16"
      width={height}
      height={height}
    >
      <Mark />
    </svg>
  ) : (
    <svg
      role="img"
      aria-label="Finder"
      viewBox="0 0 448 128"
      width={height * 3.5}
      height={height}
    >
      <g transform="scale(8)">
        <Mark />
      </g>
      <path fill="currentColor" transform="scale(.1)" d={NAME} />
    </svg>
  )
}
