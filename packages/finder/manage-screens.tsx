// The settings of the Casa and of a profile.
import { Text, View } from 'react-native'
import { device, client, account } from './app-device'
import { type Screen } from './app-screens'
import { body } from './cinema'
import { Manage } from './manage'
import { BackLink, ListRow, PageTitle } from './page-parts'
import { type App } from './use-app'

/** Whose profile to change. */
export function accountsPage(
  app: App,
  screen: Extract<Screen, { kind: 'accounts' }>,
) {
  const { administer, back } = app
  return (
    <>
      <BackLink
        label={screen.menu ? 'Ajustes' : undefined}
        preferred={!screen.profiles.length}
        onPress={back}
      />
      <PageTitle>Reprodução</PageTitle>
      <Text className={body}>
        Escolha seu perfil para mudar áudio, legendas, PIN e quem vê seu
        histórico. Só você pode autorizar essas mudanças.
      </Text>
      <View className="gap-2">
        {screen.profiles.map(({ person, name }, index) => (
          <ListRow
            key={person}
            title={name}
            detail={'@' + person}
            preferred={index === 0}
            onPress={() => administer(screen.id, person, screen.menu)}
          />
        ))}
      </View>
    </>
  )
}

/** The settings of the Casa or of a profile. */
export function administrationPage(
  app: App,
  screen: Extract<Screen, { kind: 'administration' }>,
) {
  const { leaveAdministration, open, setPlayback, setSavedThemes } = app
  return (
    <Manage
      account={account}
      id={screen.id}
      code={screen.code}
      approval={screen.approval}
      personal={screen.personal}
      path={screen.path}
      television={device.television}
      origin={device.origin}
      send={client.administer}
      onTheme={(person, value) =>
        setSavedThemes((saved) => ({ ...saved, [person]: value }))
      }
      serviceStatus={client.serviceStatus}
      exit={() =>
        leaveAdministration(
          screen.personal ? 'playback' : 'household',
          screen.menu,
        )
      }
      signedOut={(login) => {
        setPlayback(undefined)
        void open(async () => login)
      }}
    />
  )
}
