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

const SIZES = {
  line: { disc: 'size-6', initial: 'font-strong text-caption' },
  header: { disc: 'size-7', initial: 'text-control-s' },
  tile: { disc: 'size-14', initial: 'text-title-l' },
  page: { disc: 'size-24', initial: 'text-display' },
}

/** A screen reader has her name beside it. */
export function PersonMark({
  person,
  size = 'line',
}: {
  person: Pick<StatsPerson, 'initial' | 'color'>
  size?: keyof typeof SIZES
}) {
  const { disc, initial } = SIZES[size]
  return (
    <View
      accessible={false}
      className={cn(
        'shrink-0 items-center justify-center rounded-full',
        disc,
        personFill(person),
      )}
    >
      <Text className={cn(initial, 'text-on-person')} maxFontSizeMultiplier={1}>
        {person.initial}
      </Text>
    </View>
  )
}
