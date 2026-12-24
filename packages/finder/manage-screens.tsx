// The settings of the Casa and of a profile.
import { Text, View } from 'react-native'
import { device, client, account } from './app-device'
import { type Screen } from './app-screens'
import { body } from './cinema'
import { managersLine } from './household-page'
import { Manage } from './manage'
import { BackLink, ListRow, PageTitle } from './page-parts'
import { profileInUse } from './profile-in-use'
import { PROFILE_TITLES } from './profile-sections'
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
      <PageTitle>
        {screen.section ? PROFILE_TITLES[screen.section] : 'Gerenciar perfis'}
      </PageTitle>
      <Text className={body}>
        Escolha seu perfil. Só você pode autorizar as mudanças nele.
      </Text>
      <View className="gap-2">
        {screen.profiles.map(({ person, name }, index) => (
          <ListRow
            key={person}
            title={name}
            detail={'@' + person}
            preferred={index === 0}
            onPress={() =>
              administer(screen.id, {
                personal: person,
                menu: screen.menu,
                section: screen.section,
              })
            }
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
  const house = screen.household?.from
  const chooser = house?.menu.back?.chooser
  return (
    <Manage
      account={account}
      id={screen.id}
      code={screen.code}
      approval={screen.approval}
      personal={screen.personal}
      inUse={profileInUse(screen)}
      section={screen.section}
      // The picker leads to one page of hers, and a TV asks for a code each time.
      both={!screen.menu || device.television}
      path={screen.path}
      part={screen.household?.section}
      managers={house && managersLine(house.home.members, chooser?.person)}
      search={chooser && ((query) => client.search(chooser.person, query))}
      television={device.television}
      origin={device.origin}
      send={client.administer}
      onTheme={(person, value) =>
        setSavedThemes((saved) => ({ ...saved, [person]: value }))
      }
      serviceStatus={client.serviceStatus}
      exit={() => leaveAdministration(screen)}
      signedOut={(login) => {
        setPlayback(undefined)
        void open(async () => login)
      }}
    />
  )
}
