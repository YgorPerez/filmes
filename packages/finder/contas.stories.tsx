import { Text, View } from 'react-native'
import { body } from './cinema'
import { BackLink, ListRow, PageTitle } from './page-parts'
import { ScreenFrame } from './story-screen'
import { framed, phone, tv } from './story-rooms'
import { PROFILES } from './story-you'

// Gerenciar perfis (the Casa's profiles) on the phone and the TV (#2723),
// from Quem vai assistir?: whose Avatar, PIN and Reprodução to change. The same page `manage-screens.tsx` draws for `accounts`.

export default {
  title: 'Screens/Contas',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const press = () => undefined

function Contas({ television }: { television: boolean }) {
  return (
    <ScreenFrame television={television} tab="you">
      <BackLink label="Você" onPress={press} />
      <PageTitle>Gerenciar perfis</PageTitle>
      <Text className={body}>
        Escolha seu perfil. Só você pode autorizar as mudanças nele.
      </Text>
      <View className="gap-2">
        {PROFILES.map(({ person, name }, index) => (
          <ListRow
            key={person}
            title={name}
            detail={'@' + person}
            preferred={index === 0}
            onPress={press}
          />
        ))}
      </View>
    </ScreenFrame>
  )
}

export const Phone = { ...phone, render: () => <Contas television={false} /> }

export const TV = { ...tv, render: () => <Contas television /> }
