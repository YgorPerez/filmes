// The scale of a Nota in stars on the phone and the TV (#2939), and a Nota
// written, as the site's (`frontend/src/ui/ds/star-scale.tsx`). A Nota comes
// in and goes out as the stored 1 to 10, half a star each.
import { useRef, useState, type ComponentRef } from 'react'
import {
  Platform,
  Pressable,
  Text,
  View,
  type GestureResponderEvent,
} from 'react-native'
import { Image } from './image'
import { CHOICE_LABEL } from './choice-look'
import { cn } from './cn'
import { useColors } from './palette'
import { focusOn } from './question'
import {
  halfAt,
  HALVES,
  meanStars,
  meanStarsLabel,
  nearestHalf,
  predictedLabel,
  STAR_SCALE,
  starsLabel,
  starsText,
} from './stars'
import { startsFocus } from './tv-focus'
import { useLanding } from './use-landing'
import { useViewport } from './viewport-root'

const OUTLINE = { uri: 'asset:/star.png' }
const FULL = { uri: 'asset:/star-full.png' }

/** Where the remote starts with no Nota given: the middle of the row. */
const MIDDLE = 6

/** How far a finger goes along the row before it drags. */
const DRAG = 8

/** One half of a star: a tap, or OK on the remote, gives its Nota. */
function Half({
  rating,
  filled,
  ringed,
  selected,
  preferred,
  choose,
  focus,
  blur,
}: {
  rating: number
  filled: boolean
  /** The remote or the keyboard stands here. */
  ringed: boolean
  selected: boolean
  preferred: boolean
  choose: () => void
  focus: () => void
  blur: () => void
}) {
  const colors = useColors()
  const [node, land] = useLanding(preferred)
  const left = rating % 2 === 1
  return (
    <Pressable
      ref={node}
      focusable
      accessibilityRole="button"
      accessibilityLabel={starsLabel(rating)}
      aria-selected={selected}
      hasTVPreferredFocus={startsFocus(Platform.isTV, preferred)}
      onFocus={() => {
        if (Platform.isTV) focusOn(node.current)
        land()
        focus()
      }}
      onBlur={blur}
      onPress={choose}
      className={'h-12 flex-1 justify-center ' + (left ? 'items-end' : '')}
    >
      <View className="h-9 w-4.5 overflow-hidden">
        <Image
          source={filled ? FULL : OUTLINE}
          tintColor={filled ? colors.brand : colors.lineStrong}
          className={'size-9 ' + (left ? '' : 'ml-[-18px]')}
        />
      </View>
      {ringed && (
        <View className="pointer-events-none absolute inset-0 rounded-sm border-[3px] border-fg" />
      )}
    </Pressable>
  )
}

/** The scale: tap a half, drag across, or walk it with the remote, where OK
 * gives the half she stands on. */
export function StarScale({
  rating,
  choose,
  title = STAR_SCALE.label,
  focus = false,
  centred = false,
  ends = true,
}: {
  /** Her Nota, 1 to 10. */
  rating?: number | null
  /** Gives the Nota, 1 to 10. */
  choose: (rating: number) => void
  /** The words over the stars; null when the screen has its own. */
  title?: string | null
  /** The TV's remote starts here. */
  focus?: boolean
  /** The stars in the middle of a sheet of whole-width buttons, the digits
   * between the two ends (#2947). */
  centred?: boolean
  /** What its two ends mean, under the stars; not where they stand on a line
   * (#3964). */
  ends?: boolean
}) {
  const given = rating == null ? null : nearestHalf(rating)
  const [focused, setFocused] = useState<number | null>(null)
  const [dragged, setDragged] = useState<number | null>(null)
  const row = useRef<ComponentRef<typeof View>>(null)
  const start = useRef({ x: 0, y: 0, left: 0, width: 1 })
  const shown = dragged ?? focused ?? given
  const under = ({ nativeEvent }: GestureResponderEvent) =>
    halfAt(nativeEvent.pageX - start.current.left, start.current.width)
  const digits = (
    <Text
      accessible={false}
      importantForAccessibility="no"
      className={cn(
        'text-title-m text-fg',
        centred ? 'text-center' : 'w-9 text-right',
      )}
    >
      {shown === null ? '' : starsText(shown)}
    </Text>
  )
  return (
    <View className={cn('gap-1', centred && 'items-center')}>
      {title !== null && (
        <Text className={CHOICE_LABEL.secondary}>{title}</Text>
      )}
      {/* The first star stands on the page's margin, not its half's edge. */}
      <View
        className={cn(
          'flex-row items-center gap-1',
          centred ? 'w-full max-w-70' : 'ml-[-9px] max-w-82',
        )}
      >
        <View
          ref={row}
          className="flex-1 flex-row"
          onStartShouldSetResponderCapture={({ nativeEvent }) => {
            start.current.x = nativeEvent.pageX
            start.current.y = nativeEvent.pageY
            row.current?.measureInWindow((left, _top, width) => {
              start.current.left = left
              start.current.width = width
            })
            // The half under the finger still takes the tap.
            return false
          }}
          onMoveShouldSetResponderCapture={({ nativeEvent }) => {
            const across = Math.abs(nativeEvent.pageX - start.current.x)
            const along = Math.abs(nativeEvent.pageY - start.current.y)
            return across > DRAG && across > along
          }}
          onResponderGrant={(event) => setDragged(under(event))}
          onResponderMove={(event) => setDragged(under(event))}
          // The page does not take the finger back to scroll.
          onResponderTerminationRequest={() => false}
          onResponderRelease={(event) => {
            setDragged(null)
            choose(under(event))
          }}
          onResponderTerminate={() => setDragged(null)}
        >
          {HALVES.map((half) => (
            <Half
              key={half}
              rating={half}
              filled={shown !== null && half <= shown}
              ringed={focused === half}
              selected={given === half}
              preferred={focus && half === (given ?? MIDDLE)}
              choose={() => choose(half)}
              focus={() => setFocused(half)}
              blur={() => setFocused((now) => (now === half ? null : now))}
            />
          ))}
        </View>
        {!centred && digits}
      </View>
      {ends && (
        <View
          importantForAccessibility="no-hide-descendants"
          className={cn(
            'flex-row justify-between',
            centred ? 'w-full max-w-70' : 'max-w-80 pr-10',
          )}
        >
          <Text className="text-body-m text-fg-2">{STAR_SCALE.low}</Text>
          {centred && digits}
          <Text className="text-body-m text-fg-2">{STAR_SCALE.high}</Text>
        </View>
      )}
    </View>
  )
}

/** A Nota as every screen writes it: the star and "4,5". `predicted` is the
 * app's, in amber, and says so to a screen reader. */
export function Stars({
  rating,
  predicted = false,
  confidence,
  lead,
  forYou = false,
  mean = false,
  className = 'text-title-s',
  size = 16,
  maxScale = Infinity,
}: {
  /** 1 to 10, as stored or predicted. */
  rating: number
  predicted?: boolean
  /** How sure a Nota prevista is, 0 to 1, to the screen reader. */
  confidence?: number | null
  /** What comes before the star, "Sua nota ·", heard with it. */
  lead?: string
  /** A mean of Notas, which keeps its decimal: "3,8". */
  mean?: boolean
  /** "pra você" after a Nota prevista. */
  forYou?: boolean
  /** The words' type, without a colour. */
  className?: string
  /** The star's side, by the words' type. */
  size?: number
  /** How far the phone's font size may grow it, over a poster. */
  maxScale?: number
}) {
  const colors = useColors()
  const { fontScale } = useViewport()
  const side = size * Math.min(fontScale, maxScale)
  const limit = maxScale === Infinity ? undefined : maxScale
  const words = `${className} ${predicted ? 'text-mark-ink' : 'text-fg'}`
  return (
    <View
      accessible
      accessibilityLabel={[
        lead,
        predicted
          ? predictedLabel({ value: rating, confidence })
          : (mean ? meanStarsLabel : starsLabel)(rating),
      ]
        .filter(Boolean)
        .join(' ')}
      className={cn(
        'shrink flex-row items-center gap-1',
        // A number alone never leaves its star, however tight the chip.
        (lead || forYou) && 'flex-wrap',
      )}
    >
      {lead && (
        <Text className={words} maxFontSizeMultiplier={limit}>
          {lead}
        </Text>
      )}
      <Image
        source={FULL}
        tintColor={predicted ? colors.markInk : colors.brandInk}
        style={{ width: side, height: side }}
      />
      <Text className={words} maxFontSizeMultiplier={limit}>
        {(mean ? meanStars : starsText)(rating)}
        {forYou && ' ' + STAR_SCALE.forYou}
      </Text>
    </View>
  )
}

const FIVE = [1, 2, 3, 4, 5]

/** A Nota drawn large, five stars with halves (#4536): on a card where the
 * Nota is the picture. A screen reader hears it in words. */
export function StarRow({ rating }: { rating: number }) {
  const colors = useColors()
  const five = (source: typeof FULL, tint: string) =>
    FIVE.map((star) => (
      <Image
        key={star}
        source={source}
        tintColor={tint}
        className="size-6 shrink-0"
      />
    ))
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={starsLabel(rating)}
      className="flex-row self-start"
    >
      {five(OUTLINE, colors.lineStrong)}
      {/* The same five, full, as far as the Nota goes. */}
      <View
        className="absolute inset-y-0 left-0 flex-row overflow-hidden"
        style={{ width: nearestHalf(rating) * 12 }}
      >
        {five(FULL, colors.brandInk)}
      </View>
    </View>
  )
}
