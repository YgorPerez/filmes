// Controlar TV (#3035), on the phone: the open TVs that remember it, and the
// code of a TV whose QR it could not read.
import { useState } from 'react'
import { Text, View } from 'react-native'
import { Choice, label, link, primaryLabel } from './access'
import { body } from './cinema'
import { connectCode, type RemoteLinkState, type RemoteTv } from './remote-link'
import { TV_GUIDE } from './tv-guide'
import { Input } from './ui/input'

/** What to do for a TV that is not in the list. Only a TV that does not know
 * this phone needs its QR read. */
function help({ tvs, lost }: Pick<RemoteLinkState, 'tvs' | 'lost'>) {
  if (lost || tvs?.length)
    return 'Para outra TV, abra Você › Conectar celular nela e leia o QR.'
  return tvs
    ? 'Abra o Finder na TV. Se ela ainda não conhece este celular, abra Você › Conectar celular nela e leia o QR.'
    : 'Procurando as TVs abertas…'
}

export function TvPicker({
  tvs,
  lost,
  notice,
  outside = [],
  expect,
  control,
  claim,
  guide,
}: Pick<RemoteLinkState, 'tvs' | 'lost' | 'notice'> & {
  /** The TVs it also controls with Finder closed (#3145), closed now. */
  outside?: readonly RemoteTv[]
  expect?: (tv: RemoteTv) => void
  control: (id: string) => void
  claim: (code: string) => void
  /** Opens the guide to put Finder on a TV (#4021). */
  guide: () => void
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
      {lost && (
        <Text accessibilityLiveRegion="polite" className={body}>
          {`Reconectando a ${lost.name}… O controle volta sozinho quando o Finder abrir nela.`}
        </Text>
      )}
      {tvs?.map(({ id, name }) => (
        <Choice key={id} onPress={() => control(id)}>
          <Text className={label}>{name}</Text>
        </Choice>
      ))}
      {outside.map((tv) => (
        <Choice
          key={tv.id}
          onPress={() => expect?.(tv)}
          accessibilityLabel={`${tv.name}, com o Finder fechado`}
        >
          <Text className={label}>{tv.name}</Text>
          <Text className={body}>Finder fechado</Text>
        </Choice>
      ))}
      <Text className={body}>{help({ tvs, lost })}</Text>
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
          <Text className={primaryLabel}>Conectar</Text>
        </Choice>
      )}
      <Choice quiet onPress={guide}>
        <Text className={link}>{TV_GUIDE.open}</Text>
      </Choice>
    </View>
  )
}
