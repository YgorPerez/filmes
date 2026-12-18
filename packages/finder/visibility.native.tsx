import { Alert, Text, View } from 'react-native'
import type { SwitchProps } from './administration'
import { body } from './cinema'
import { Choice, label } from './access'

export function VisibilitySwitch({
  action,
  title,
  description,
  person,
  on,
  save,
}: SwitchProps) {
  const confirm = () =>
    Alert.alert(
      (on ? 'Desativar' : 'Ativar') + ' “' + title + '”?',
      description,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Confirmar',
          onPress: () => save?.({ action, person, value: !on }),
        },
      ],
    )
  return (
    <View style={{ gap: 8 }}>
      <Choice selected={on} onPress={confirm}>
        <Text className={label}>
          {title} · {on ? 'Ligado' : 'Desligado'}
        </Text>
      </Choice>
      <Text className={body}>{description}</Text>
    </View>
  )
}
