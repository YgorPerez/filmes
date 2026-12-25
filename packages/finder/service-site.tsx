import { Linking, Text, View } from 'react-native'
import { Choice, label } from './access'
import { body } from './cinema'

/** A service's own site (#2131): it opens in the device's browser, and the
 * address stays on screen for a TV without one. */
export function ServiceSite({
  site: { label: title, url },
}: {
  site: { label: string; url: string }
}) {
  return (
    <View className="gap-1">
      <Choice
        onPress={() => {
          Linking.openURL(url).catch(() => undefined)
        }}
      >
        <Text className={label}>{title}</Text>
      </Choice>
      <Text className={body}>{url}</Text>
    </View>
  )
}
