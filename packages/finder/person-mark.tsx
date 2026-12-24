import { View } from 'react-native'
import { cn } from './cn'
import type { StatsPerson } from './stats-page'
import { Text } from './ui/text'

// A Pessoa on a chart of several (#3196, spec #3166, D26): her initial on her colour, always beside her name.

/** Each colour, written out so Tailwind finds them. */
const FILLS = [
  'bg-person-1',
  'bg-person-2',
  'bg-person-3',
  'bg-person-4',
  'bg-person-5',
  'bg-person-6',
]

export const personFill = ({ color }: Pick<StatsPerson, 'color'>) =>
  FILLS[(color - 1) % FILLS.length]

/** A screen reader has her name beside it. */
export function PersonMark({ person }: { person: StatsPerson }) {
  return (
    <View
      accessible={false}
      className={cn(
        'size-6 shrink-0 items-center justify-center rounded-full',
        personFill(person),
      )}
    >
      <Text
        className="font-strong text-caption text-on-person"
        maxFontSizeMultiplier={1}
      >
        {person.initial}
      </Text>
    </View>
  )
}
