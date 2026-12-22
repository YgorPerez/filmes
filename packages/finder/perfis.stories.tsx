import { Text } from 'react-native'
import { Choice, label, Viewers } from './access'
import { HOUSEHOLD } from './story-household'
import { framed, phone, tv } from './story-rooms'
import { ScreenFrame } from './story-screen'

// Perfis on the phone and the TV (#2723): "Quem está assistindo?" over the
// Casa's profiles, one under a PIN and one Infantil, with Ana and Iara
// marked as last time; then the session code and Gerenciar perfis, as
// `views.profiles` in `index.tsx` draws them. Outside her shell.

export default {
  title: 'Screens/Perfis',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const press = () => undefined

function Perfis({ television }: { television: boolean }) {
  return (
    <ScreenFrame television={television}>
      <Viewers
        unlock={async () => undefined}
        television={television}
        origin="https://finder.temestudo.cloud"
        profiles={HOUSEHOLD}
        last={{ people: ['ana', 'iara'], chooser: 'ana' }}
        choose={press}
      />
      <Choice onPress={press}>
        <Text className={label}>Tenho um código de Sessão</Text>
      </Choice>
      <Choice quiet onPress={press}>
        <Text className={label}>Gerenciar perfis</Text>
      </Choice>
    </ScreenFrame>
  )
}

export const Phone = { ...phone, render: () => <Perfis television={false} /> }

export const TV = { ...tv, render: () => <Perfis television /> }
