import { Alert, Text, View } from 'react-native'
import type { SwitchProps } from './administration'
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
      <Choice onPress={confirm}>
        <Text style={label}>
          {title} · {on ? 'Ligado' : 'Desligado'}
        </Text>
      </Choice>
      <Text style={{ color: '#d8ccd0', fontSize: 16 }}>{description}</Text>
    </View>
  )
}
