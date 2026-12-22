// The scale of a Nota on the phone and the TV: the same in the title page,
// the card's menu, Meu gosto and Registrar que vi.
import { Text, View } from 'react-native'
import { Choice, label, link } from './access'

export function RatingScale({
  rating,
  choose,
  focus = false,
}: {
  rating?: number
  choose: (value: number) => void
  focus?: boolean
}) {
  return (
    <>
      <Text className={label}>Nota de 1 a 10</Text>
      <View className="flex-row flex-wrap gap-2">
        {Array.from({ length: 10 }, (_, i) => i + 1).map((value) => (
          <Choice
            key={value}
            compact
            selected={rating === value}
            accessibilityLabel={'Nota ' + value}
            preferred={focus && value === (rating ?? 1)}
            onPress={() => choose(value)}
          >
            <Text className={rating === value ? link : label}>{value}</Text>
          </Choice>
        ))}
      </View>
      <View className="flex-row justify-between">
        <Text className="text-body-m text-fg-2">1 · não gostei</Text>
        <Text className="text-body-m text-fg-2">adorei · 10</Text>
      </View>
    </>
  )
}
