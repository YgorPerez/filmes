// Before her profile: the login and the pairing.
import { useEffect, useState } from 'react'
import { Linking } from 'react-native'
import { Login } from './access'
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
  return <LoginScreen app={app} screen={screen} />
}

/** Whether this device has downloads of anyone's. */
function useHasDownloads() {
  const [some, setSome] = useState(false)
  useEffect(() => {
    let here = true
    void client.downloads().then(
      ({ profiles }) => here && setSome(profiles.length > 0),
      () => undefined,
    )
    return () => {
      here = false
    }
  }, [])
  return some
}

function LoginScreen({
  app,
  screen,
}: {
  app: App
  screen: Extract<Screen, { kind: 'login' }>
}) {
  const { downloads, invitation, launchPhone, open, target } = app
  const some = useHasDownloads()
  return (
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
      continueAccount={() => void app.continueAccount(screen)}
      enterSession={invitation.enter}
      downloads={some ? downloads : undefined}
      about={() => app.setScreen({ kind: 'about', back: screen })}
      report={() => app.report()}
      returned={screen.from}
    />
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
      from={screen.back && 'Sua Conta'}
      back={back}
    />
  )
}
