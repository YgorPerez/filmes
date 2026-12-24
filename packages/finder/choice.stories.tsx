import { Text, View } from 'react-native'
import { Choice, label, link } from './access'
import { framed, phone, tv } from './story-rooms'

// The phone's and the TV's one button (#2150, ADR 0016) in each of its
// kinds: the default, primary, selected, excluded, a compact chip, a quiet
// link and an on/off switch.

export default { title: 'Screens/Choice', decorators: [framed] }

const press = () => undefined

function Choices() {
  return (
    <View className="gap-3 p-4">
      <Choice primary onPress={press}>
        <Text className="text-title-s text-on-brand">Assistir</Text>
      </Choice>
      <Choice onPress={press}>
        <Text className={label}>Ver detalhes</Text>
      </Choice>
      <Choice selected onPress={press}>
        <Text className={label}>1080p · escolhida</Text>
      </Choice>
      <Choice excluded onPress={press}>
        <Text className="text-title-s text-on-excluded">Sem terror</Text>
      </Choice>
      <View className="flex-row flex-wrap gap-2">
        <Choice compact onPress={press}>
          <Text className={label}>Drama</Text>
        </Choice>
        <Choice compact selected onPress={press}>
          <Text className={label}>Comédia</Text>
        </Choice>
      </View>
      <Choice checked onPress={press}>
        <Text className={label}>Legendas: ligadas</Text>
      </Choice>
      <Choice quiet onPress={press}>
        <Text className={link}>Voltar</Text>
      </Choice>
    </View>
  )
}

export const Phone = { ...phone, render: () => <Choices /> }

export const TV = { ...tv, render: () => <Choices /> }
