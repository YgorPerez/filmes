import type { ReactNode } from 'react'
import { View } from 'react-native'

/** The page's play and, while a TV is open, Assistir na TV beside it (#3037).
 * The play takes the room that is left: all of it when it is alone. */
export const PlayRow = ({ play, tv }: { play: ReactNode; tv?: ReactNode }) => (
  <View className="flex-row flex-wrap gap-2">
    <View className="grow">{play}</View>
    {tv}
  </View>
)
