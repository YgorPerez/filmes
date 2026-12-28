// A studio as its logo (#4524) on the phone and the TV, or its name where
// there is none or it does not come. As the site's `ds/studio-logo.tsx`: a
// light plate, and a thin dark edge that holds the light logos on it.
import { useState } from 'react'
import { Text, View } from 'react-native'
import { cn } from './cn'
import { Image } from './image'
import { theme } from './theme.ts'

/** The logo again in the edge's colour, this far to each side: an older
 * Android draws no shadow of a picture's shape. */
const EDGE = 0.75
const SIDES = [
  { left: -EDGE, top: 0 },
  { left: EDGE, top: 0 },
  { left: 0, top: -EDGE },
  { left: 0, top: EDGE },
] as const

export function StudioLogo({
  name,
  logo,
  links,
}: {
  name: string
  logo?: string
  /** It opens a page: its name has the colour of a link. */
  links: boolean
}) {
  const [broken, setBroken] = useState<string>()
  if (!logo || broken === logo)
    return (
      <View className="min-h-14 w-full items-center justify-center rounded-md border border-line bg-sunken p-2">
        <Text
          className={cn(
            'text-center text-control-s',
            links ? 'text-brand-ink' : 'text-fg',
          )}
        >
          {name}
        </Text>
      </View>
    )
  const source = { uri: logo }
  return (
    <View className="min-h-14 w-full justify-center rounded-md border border-line bg-logo-plate px-2.5 py-2">
      <View className="h-9 w-full">
        {SIDES.map((side) => (
          <Image
            key={`${side.left} ${side.top}`}
            accessible={false}
            source={source}
            resizeMode="contain"
            tintColor={theme.color.logoEdge}
            className="absolute h-9 w-full opacity-50"
            style={side}
          />
        ))}
        <Image
          testID="studio-logo"
          accessible={false}
          source={source}
          resizeMode="contain"
          onError={() => setBroken(logo)}
          className="absolute h-9 w-full"
        />
      </View>
    </View>
  )
}
