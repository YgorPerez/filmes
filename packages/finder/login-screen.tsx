// Before her profile: the login and the pairing.
import { Linking, Text, View } from 'react-native'
import { Choice, label, Login } from './access'
import { yourAccount } from './app-buttons'
import { device, client } from './app-device'
import { type Screen } from './app-screens'
import { PairScreen } from './pair-screen'
import { toast } from './toast'
import { type App } from './use-app'

/** What opens without a Casa: a Sessão by its code, and what is saved here. */
function withoutCasa({ downloads, invitation }: App, returned: boolean) {
  return (
    <>
      <Choice onPress={invitation.enter}>
        <Text className={label}>Tenho um código de Sessão</Text>
      </Choice>
      <Choice preferred={returned} onPress={downloads}>
        <Text className={label}>Downloads neste aparelho</Text>
      </Choice>
    </>
  )
}

/** The login of a Casa or of a person. */
export function loginPage(
  app: App,
  screen: Extract<Screen, { kind: 'login' }>,
) {
  const { launchPhone, open, target } = app
  return (
    <>
      <Login
        editing={device.editingForm}
        television={device.television}
        signIn={(identifier, password) =>
          void open(async (current) => {
            const next = await client.signIn(identifier, password)
            if (next.kind === 'login') return { ...next, back: screen.back }
            return !device.television && next.kind === 'profiles'
              ? launchPhone(current, next, target)
              : next
          })
        }
        refused={screen.refused}
        noQr={screen.noQr}
        pair={() =>
          void open(
            // The TV's login opens on the QR, or says here why not.
            device.television
              ? async () => ({ kind: 'login' })
              : client.challenge,
          )
        }
        returned={screen.from}
      />
      {withoutCasa(app, screen.from === 'downloads')}
      {yourAccount(app)}
    </>
  )
}

/** The code the Dono approves; the TV starts here (#3039). */
export function pairPage(app: App, screen: Extract<Screen, { kind: 'pair' }>) {
  const { back, setScreen } = app
  return (
    <>
      <PairScreen
        pairing={screen}
        openUrl={(url) =>
          void Linking.openURL(url).catch(() =>
            toast('Não foi possível abrir o navegador.'),
          )
        }
        back={back}
        password={() => setScreen({ kind: 'login', back: screen })}
      />
      {device.television && (
        <View className="flex-row gap-4">
          {withoutCasa(app, screen.from === 'downloads')}
        </View>
      )}
    </>
  )
}
