import { Text } from 'react-native'
import { Choice, label, ProfileAvatar } from './access'
import { SettingsMenu } from './settings-screens'
import { ScreenFrame } from './story-screen'
import { framed, phone, tv } from './story-rooms'
import { ANA, ORIGIN } from './story-you'

// Você on the phone and the TV (#2723): the menu her tab opens, with her
// face, the Perfil, the Aparelho and the Casa, then her shortcuts. The phone
// adds Sua Conta and Sair do perfil; the TV, Importar histórico and No
// celular.

export default {
  title: 'Screens/Voce',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const press = () => undefined

/** The menu's shortcuts, as `index.tsx` lists them. */
const SHORTCUTS = [
  'Amigos',
  'Histórico',
  'Listas',
  'Meu gosto',
  'Estatísticas',
  'Retrospectiva',
  'Como os outros me veem',
]

const choice = (text: string) => (
  <Choice key={text} onPress={press}>
    <Text className={label}>{text}</Text>
  </Choice>
)

function Voce({ television }: { television: boolean }) {
  return (
    <ScreenFrame television={television} tab="you" center>
      <SettingsMenu
        name={ANA.name}
        avatar={<ProfileAvatar profile={ANA} size={72} origin={ORIGIN} />}
        profile={press}
        device={press}
        household={press}
        account={television ? undefined : press}
      >
        {television && choice('Importar histórico')}
        {SHORTCUTS.map(choice)}
        {television && choice('No celular')}
        {choice('Trocar perfil')}
        {!television && choice('Sair do perfil')}
        <Choice quiet onPress={press}>
          <Text className={label}>Voltar</Text>
        </Choice>
      </SettingsMenu>
    </ScreenFrame>
  )
}

export const Phone = { ...phone, render: () => <Voce television={false} /> }

export const TV = { ...tv, render: () => <Voce television /> }
