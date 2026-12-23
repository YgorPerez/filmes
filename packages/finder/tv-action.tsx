import { Text } from 'react-native'
import { Choice, label } from './access'

/** Assistir na TV, on the phone (#3037): beside the page's play, or, with a
 * `code`, words alone on that episode's row. */
export const TvAction = ({
  code,
  play,
}: {
  code?: string
  play: () => void
}) => (
  <Choice
    quiet={!!code}
    accessibilityLabel={code && `Assistir ${code} na TV`}
    onPress={play}
  >
    <Text className={label}>Assistir na TV</Text>
  </Choice>
)
