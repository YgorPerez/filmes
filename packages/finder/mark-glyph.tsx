import { View } from 'react-native'
import { cn } from './cn'
import { useColors } from './palette'

// The icons of her marks on a title's page (#2979), the site's `plus`, `check`
// and `eye` (`frontend/src/ui/ds/icons.tsx`). The app has no SVG, so each is
// Views in the words' ink, as the play triangle is (play-action.tsx).

export type MarkIcon = 'plus' | 'check' | 'eye'

const STROKE = 2

/** One of them, in a 20px box; a screen reader hears the words beside it. */
export function MarkGlyph({ icon }: { icon: MarkIcon }) {
  const { fg } = useColors()
  const bar = { position: 'absolute', backgroundColor: fg } as const
  const line = { position: 'absolute', borderColor: fg } as const
  return (
    <View accessible={false} className="size-5 items-center justify-center">
      {icon === 'plus' && (
        <>
          <View style={[bar, { width: 14, height: STROKE }]} />
          <View style={[bar, { width: STROKE, height: 14 }]} />
        </>
      )}
      {icon === 'check' && (
        <View
          style={[
            line,
            {
              top: 2,
              width: 7,
              height: 13,
              borderRightWidth: STROKE,
              borderBottomWidth: STROKE,
              transform: [{ rotate: '42deg' }],
            },
          ]}
        />
      )}
      {icon === 'eye' && (
        <>
          {/* Two corners round and two sharp: on its side, an eye. */}
          <View
            style={[
              line,
              {
                width: 14,
                height: 14,
                borderWidth: STROKE,
                borderTopLeftRadius: 14,
                borderBottomRightRadius: 14,
                transform: [{ rotate: '45deg' }],
              },
            ]}
          />
          <View style={[bar, { width: 5, height: 5, borderRadius: 3 }]} />
        </>
      )}
    </View>
  )
}

/** Turned from a corner at its right foot. The corner's middle is off the
 * box's, so each is moved half its height back. */
const TURNS = {
  down: [{ translateY: -3 }, { rotate: '45deg' }],
  up: [{ translateY: 3 }, { rotate: '225deg' }],
  right: [{ translateX: -3 }, { rotate: '-45deg' }],
  left: [{ translateX: 3 }, { rotate: '135deg' }],
}

/** The arrow of what opens (#3196), the site's `chevronDown` and
 * `chevronRight`: down in place, up once open, right for another page. */
export function Chevron({
  to,
  className,
  color,
}: {
  to: keyof typeof TURNS
  /** Its ink, as `border-*`. */
  className?: string
  /** Its ink over a picture, the same in both themes. */
  color?: string
}) {
  return (
    <View
      accessible={false}
      className="size-5 shrink-0 items-center justify-center"
    >
      <View
        className={cn('size-[9px] border-fg-2', className)}
        style={{
          borderRightWidth: STROKE,
          borderBottomWidth: STROKE,
          transform: TURNS[to],
          ...(color !== undefined && { borderColor: color }),
        }}
      />
    </View>
  )
}
