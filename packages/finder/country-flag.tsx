// A country's flag on the phone and the TV (#4516), as the site's `ds/country-flag.tsx`: a picture the APK carries, or
// the country's code. Decoration: whoever shows it also writes the country's name.
import { useState } from 'react'
import { Text, View } from 'react-native'
import { asset } from './asset'
import { cn } from './cn'
import { countryMark } from './country-flags'
import { Image } from './image'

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
    mark: 'size-full items-end justify-start p-2',
    text: 'text-title-l',
  },
} as const

const frame = (size: keyof typeof SIZES) =>
  size === 'cover' ? '' : 'rounded-xs border border-line'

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
      <Image
        accessible={false}
        source={asset('country-' + mark.flag)}
        onError={() => setFailed(mark.flag)}
        resizeMode="cover"
        className={cn('shrink-0', frame(size), box)}
      />
    )
  return (
    <View
      aria-hidden
      importantForAccessibility="no-hide-descendants"
      className={cn(
        'shrink-0 items-center justify-center bg-sunken',
        frame(size),
        codeBox,
      )}
    >
      <Text
        maxFontSizeMultiplier={1}
        numberOfLines={1}
        className={cn('tracking-normal text-fg-2', text)}
      >
        {mark.code}
      </Text>
    </View>
  )
}
