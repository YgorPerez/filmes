import { Text } from 'react-native'
import { UpdateNotice } from './about-parts'
import { Choice, label, ProfileAvatar } from './access'
import { SettingsMenu } from './settings-screens'
import { ScreenFrame } from './story-screen'
import { framed, phone, tv } from './story-rooms'
import { ANA, ORIGIN } from './story-you'

// Você on the phone and the TV (#2723, #2808): the menu her tab opens, with
// her face and the site's three groups, then Trocar perfil. The phone adds
// Sua Conta and Sair do perfil; the TV, Importar histórico and No celular.
// While an update waits, its notice stands over the rows (#2945).

export default {
  title: 'Screens/Voce',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const press = () => undefined

const choice = (text: string) => (
  <Choice onPress={press}>
    <Text className={label}>{text}</Text>
  </Choice>
)

function Voce({
  television,
  updateReady = false,
}: {
  television: boolean
  updateReady?: boolean
}) {
  return (
    <ScreenFrame television={television} tab="you">
      <SettingsMenu
        name={ANA.name}
        avatar={<ProfileAvatar profile={ANA} size={72} origin={ORIGIN} />}
        back={press}
        version="1.2.0"
        notice={updateReady && <UpdateNotice update={press} />}
        rows={{
          taste: press,
          history: press,
          lists: press,
          stats: press,
          review: press,
          preview: press,
          friends: press,
          profile: press,
          device: press,
          household: press,
          about: press,
          ...(television ? { import: press, site: press } : { account: press }),
        }}
      >
        {choice('Trocar perfil')}
        {!television && choice('Sair do perfil')}
      </SettingsMenu>
    </ScreenFrame>
  )
}

export const Phone = { ...phone, render: () => <Voce television={false} /> }

export const PhoneUpdateReady = {
  ...phone,
  render: () => <Voce television={false} updateReady />,
}

export const TV = { ...tv, render: () => <Voce television /> }
