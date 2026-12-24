import { Text } from 'react-native'
import { Choice, label } from './access'
export function button(title: string, press: () => void) {
  return (
    <Choice key={title} onPress={press}>
      <Text className={label}>{title}</Text>
    </Choice>
  )
}
