import { View } from 'react-native'
import type { TitleKindName } from '@filmes/engine/title-word'
import { EXPLORE_WORDS } from './explore-words'
import { kindRow, kindStateOf, type KindFields } from './kind-choices'
import { TriSeat } from './tri-seat'

/** Filmes, Séries and Anime over a list of titles (#3189), as the site's
 * `kind-row.tsx`: Explorar's three taps, only for the kinds the list has,
 * and nothing where no kind cuts it. */
export function KindSeats({
  kinds = {},
  held = [],
  go,
}: {
  kinds?: KindFields
  held?: readonly TitleKindName[]
  go: (next: KindFields) => void
}) {
  const choices = kindRow(kindStateOf(kinds), held)
  if (choices.length === 0) return null
  return (
    <View
      accessibilityLabel={EXPLORE_WORDS.kinds}
      className="max-w-full flex-row flex-wrap gap-2"
    >
      {choices.map(({ key, label, state, next }) => (
        <TriSeat
          key={key}
          label={label}
          state={state}
          onPress={() => go(next)}
        />
      ))}
    </View>
  )
}
