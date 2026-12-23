// Before her profile: the login and the pairing.
import { Linking, Text } from 'react-native'
import { Choice, label, Login } from './access'
import { yourAccount } from './app-buttons'
import { device, client } from './app-device'
import { type Screen } from './app-screens'
import { PairScreen } from './pair-screen'
import { toast } from './toast'
import { type App } from './use-app'

/** The login of a Casa or of a person. */
export function loginPage(
  app: App,
  screen: Extract<Screen, { kind: 'login' }>,
) {
  const { downloads, invitation, launchPhone, open, target } = app
  return (
    <>
      <Login
        editing={device.editingForm}
        television={device.television}
        signIn={(identifier, password) =>
          void open(async (current) => {
            const next = await client.signIn(identifier, password)
            return !device.television && next.kind === 'profiles'
              ? launchPhone(current, next, target)
              : next
          })
        }
        refused={screen.refused}
        pair={() => void open(client.challenge)}
        returned={screen.from}
      />
      <Choice onPress={invitation.enter}>
        <Text className={label}>Tenho um código de Sessão</Text>
      </Choice>
      <Choice preferred={screen.from === 'downloads'} onPress={downloads}>
        <Text className={label}>Downloads neste aparelho</Text>
      </Choice>
      {yourAccount(app)}
    </>
  )
}

/** The code the Dono approves. */
export function pairPage(app: App, screen: Extract<Screen, { kind: 'pair' }>) {
  const { back, checkPairing } = app
  return (
    <PairScreen
      pairing={screen}
      television={device.television}
      check={checkPairing}
      openUrl={(url) =>
        void Linking.openURL(url).catch(() =>
          toast('Não foi possível abrir o navegador.'),
        )
      }
      back={back}
    />
  )
}
