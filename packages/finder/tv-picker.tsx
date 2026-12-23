// Controlar TV (#3035), on the phone: the open TVs that remember it, and the
// code of a TV whose QR it could not read.
import { useState } from 'react'
import { Text, View } from 'react-native'
import { Choice, label } from './access'
import { body } from './cinema'
import { connectCode, type RemoteLinkState } from './remote-link'
import { Input } from './ui/input'

export function TvPicker({
  tvs,
  notice,
  control,
  claim,
}: Pick<RemoteLinkState, 'tvs' | 'notice'> & {
  control: (id: string) => void
  claim: (code: string) => void
}) {
  const [typed, setTyped] = useState('')
  const code = connectCode(typed)
  function submit() {
    if (code === undefined) return
    claim(code)
    setTyped('')
  }
  return (
    <View className="gap-2">
      {notice && (
        <Text accessibilityRole="alert" className={body}>
          {notice}
        </Text>
      )}
      {tvs?.map(({ id, name }) => (
        <Choice key={id} onPress={() => control(id)}>
          <Text className={label}>{name}</Text>
        </Choice>
      ))}
      <Text className={body}>
        {tvs?.length
          ? 'Para outra TV, abra Conectar celular no menu dela e leia o QR.'
          : 'Na TV, abra Conectar celular no menu do Finder e leia o QR com este celular.'}
      </Text>
      <Input
        accessibilityLabel="Código da TV"
        placeholder="Ou digite o código da TV"
        autoCapitalize="characters"
        autoCorrect={false}
        maxLength={12}
        value={typed}
        onChangeText={setTyped}
        returnKeyType="go"
        onSubmitEditing={submit}
      />
      {code !== undefined && (
        <Choice primary onPress={submit}>
          <Text className={label}>Conectar</Text>
        </Choice>
      )}
    </View>
  )
}
