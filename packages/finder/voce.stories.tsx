import { Text, View } from 'react-native'
import { UpdateNotice } from './about-parts'
import { Choice, label, ProfileAvatar } from './access'
import { SettingsPage, YouMenuPage } from './settings-screens'
import { ScreenFrame } from './story-screen'
import { framed, phone, tv } from './story-rooms'
import { ANA, ORIGIN } from './story-you'

// Você on the phone and the TV (#2723, #2972): the menu her tab opens, with
// her face, which opens her Perfil, the site's rows and the ways out of the
// profile; then Ajustes. While an update waits, its notice stands over the
// rows (#2945).

export default {
  title: 'Screens/Voce',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const press = () => undefined

const choice = (text: string) => (
  <View className="flex-1">
    <Choice onPress={press}>
      <Text className={label}>{text}</Text>
    </Choice>
  </View>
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
      <YouMenuPage
        name={ANA.name}
        avatar={<ProfileAvatar profile={ANA} size={56} origin={ORIGIN} />}
        back={television ? press : undefined}
        version="1.2.0"
        notice={updateReady && <UpdateNotice update={press} />}
        rows={{
          preview: press,
          taste: press,
          history: press,
          lists: press,
          stats: press,
          household: press,
          ...(!television && { scan: press, remote: press }),
          downloads: press,
          settings: press,
          about: press,
          report: press,
        }}
      >
        {choice('Trocar perfil')}
        {!television && choice('Sair do perfil')}
      </YouMenuPage>
    </ScreenFrame>
  )
}

export const Phone = { ...phone, render: () => <Voce television={false} /> }

export const PhoneUpdateReady = {
  ...phone,
  render: () => <Voce television={false} updateReady />,
}

export const TV = { ...tv, render: () => <Voce television /> }

function Ajustes({ television }: { television: boolean }) {
  return (
    <ScreenFrame television={television} tab="you">
      <SettingsPage
        back={press}
        rows={{
          profile: press,
          playback: press,
          device: press,
          reports: press,
          ...(television ? { import: press, site: press } : { account: press }),
        }}
      />
    </ScreenFrame>
  )
}

export const PhoneSettings = {
  ...phone,
  render: () => <Ajustes television={false} />,
}

export const TVSettings = { ...tv, render: () => <Ajustes television /> }
