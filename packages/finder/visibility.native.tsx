import { Text, View } from 'react-native'
import type { SwitchProps } from './administration'
import { body } from './cinema'
import { ask } from './question'
import { PreferenceSwitch } from './settings-screens'

export function VisibilitySwitch({
  action,
  title,
  description,
  person,
  on,
  save,
}: SwitchProps) {
  const confirm = () =>
    ask({
      title: (on ? 'Desativar' : 'Ativar') + ' “' + title + '”?',
      text: description,
      answers: [
        {
          text: 'Confirmar',
          onPress: () => save?.({ action, person, value: !on }),
        },
      ],
    })
  return (
    <View style={{ gap: 8 }}>
      <PreferenceSwitch title={title} on={on} toggle={confirm} />
      <Text className={body}>{description}</Text>
    </View>
  )
}
