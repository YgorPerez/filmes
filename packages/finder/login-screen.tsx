// Before her profile: the login and the pairing.
import { memo, useEffect, useState } from 'react'
import { Linking, Text, View } from 'react-native'
import { Choice, label, Login } from './access'
import { device, client } from './app-device'
import { type Screen } from './app-screens'
import { PairScreen } from './pair-screen'
import { toast } from './toast'
import { type Pages } from './use-app'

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

/** What opens without a Casa, under the TV's QR: a Sessão by its code, and
 * what is saved here, if anything is. */
function WithoutCasa({
  downloads,
  enterSession,
  returned,
}: Pick<Pages['pair'], 'downloads' | 'enterSession'> & {
  /** She came back from the downloads: the TV's focus is on them. */
  returned: boolean
}) {
  const some = useHasDownloads()
  return (
    <View className="flex-row gap-4">
      <Choice onPress={enterSession}>
        <Text className={label}>Tenho um código de Sessão</Text>
      </Choice>
      {(some || returned) && (
        <Choice preferred={returned} onPress={downloads}>
          <Text className={label}>Downloads neste aparelho</Text>
        </Choice>
      )}
    </View>
  )
}

/** The login of a Casa or of a person. */
export const LoginPage = memo(function LoginPage({
  continueAccount,
  downloads,
  enterSession,
  launchPhone,
  open,
  report,
  screen,
  setScreen,
  target,
}: Pages['login'] & { screen: Extract<Screen, { kind: 'login' }> }) {
  const some = useHasDownloads()
  return (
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
      // The TV's login opens on the QR, or says here why not.
      pair={() => void open(async () => ({ kind: 'login' }))}
      continueAccount={() => void continueAccount(screen)}
      enterSession={enterSession}
      downloads={some ? downloads : undefined}
      about={() => setScreen({ kind: 'about', back: screen })}
      report={() => report()}
      returned={screen.from}
    />
  )
})

/** The code the Dono approves; the TV starts here (#3039). */
export const PairPage = memo(function PairPage({
  back,
  downloads,
  enterSession,
  screen,
  setScreen,
}: Pages['pair'] & { screen: Extract<Screen, { kind: 'pair' }> }) {
  return (
    <>
      <PairScreen
        pairing={screen}
        openUrl={(url) =>
          void Linking.openURL(url).catch(() =>
            toast('Não foi possível abrir o navegador.'),
          )
        }
        backTo={screen.back && 'Sua Conta'}
        back={back}
        password={() => setScreen({ kind: 'login', back: screen })}
      />
      {device.television && (
        <WithoutCasa
          downloads={downloads}
          enterSession={enterSession}
          returned={screen.from === 'downloads'}
        />
      )}
    </>
  )
})
