import { View } from 'react-native'
import { progressPercent } from './progress'

export function EstimateBar({ estimate }: { estimate: string }) {
  const now = progressPercent(estimate)
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: 100, now, text: estimate }}
      className="h-2 w-full overflow-hidden rounded-full bg-lifted"
    >
      <View
        className="h-full rounded-full bg-brand"
        style={{ width: `${now}%` }}
      />
    </View>
  )
}
