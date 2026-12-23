import { Text } from 'react-native'
import { Choice, label } from './access'

/** Assistir na TV, on the phone (#3037): beside the page's play, or in the
 * sheet of an episode, which names it. */
export const TvAction = ({ play }: { play: () => void }) => (
  <Choice onPress={play}>
    <Text className={label}>Assistir na TV</Text>
  </Choice>
)
