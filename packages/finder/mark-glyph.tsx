import { View } from 'react-native'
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
