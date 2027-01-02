// The settings of the Casa and of a profile.
import { memo, useState } from 'react'
import { Text, View } from 'react-native'
import {
  approvalQr,
  device,
  client,
  account,
  network,
  openWeb,
} from './app-device'
import { type Screen } from './app-screens'
import { body } from './cinema'
import { enterSource } from './household-enter-source'
import { ENTER_WORDS, managersLine } from './household-page'
import { HouseholdFirstPage, HouseholdTechnicalPage } from './household-screen'
import { HouseholdSharePage } from './household-share-page'
import { Manage } from './manage'
import { BackLink, ListRow, PageTitle } from './page-parts'
import { profileInUse } from './profile-in-use'
import { PROFILE_TITLES } from './profile-sections'
import { profileReturn, profileVisit } from './tab-pages'
import { TV_GUIDE_PATH } from './tv-guide'
import { type Pages } from './use-app'

/** Whose profile to change. */
export const AccountsPage = memo(function AccountsPage({
  administer,
  back,
  screen,
}: Pages['accounts'] & { screen: Extract<Screen, { kind: 'accounts' }> }) {
  return (
    <>
      <BackLink
        label={screen.menu && profileReturn(screen.menu, screen.section).label}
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
})

/** The settings of the Casa or of a profile. */
export const AdministrationPage = memo(function AdministrationPage({
  leaveAdministration,
  open,
  profileChanged,
  screen,
  setPlayback,
  setSavedThemes,
}: Pages['administration'] & {
  screen: Extract<Screen, { kind: 'administration' }>
}) {
  const [visit] = useState(() => profileVisit(profileChanged))
  const house = screen.household?.from
  const chooser = house?.menu.back?.chooser
  const { id, code, approval, approvalFor, personal, share } = screen
  if (share && personal)
    return (
      <HouseholdSharePage
        id={id}
        code={code}
        person={personal}
        approval={approval}
        share={() =>
          network('administrar', { action: 'compartilhar', person: personal })
        }
        exit={() => leaveAdministration(screen)}
      />
    )
  return (
    <Manage
      account={account}
      id={id}
      code={code}
      approval={approval}
      askApproval={approvalFor && (() => approvalQr(approvalFor))}
      personal={personal}
      inUse={profileInUse(screen)}
      menu={screen.menu}
      section={screen.section}
      // The picker leads to one page of hers.
      both={!screen.menu || device.television}
      path={screen.path}
      part={screen.household?.section}
      managers={house && managersLine(house.home.members, chooser?.person)}
      search={chooser && ((query) => client.search(chooser.person, query))}
      television={device.television}
      tvGuide={device.television ? undefined : () => openWeb(TV_GUIDE_PATH)}
      origin={device.origin}
      send={client.administer}
      openedProfile={client.openedProfile}
      visit={visit}
      onTheme={(person, value) =>
        setSavedThemes((saved) => ({ ...saved, [person]: value }))
      }
      serviceStatus={client.serviceStatus}
      exit={() => leaveAdministration(screen, visit)}
      signedOut={(login) => {
        setPlayback(undefined)
        void open(async () => login)
      }}
    />
  )
})

/** The Casa's first page, or its Ajustes técnicos. */
export const HouseholdPage = memo(function HouseholdPage({
  administer,
  back,
  screen,
  setScreen,
  verifiedPerson,
}: Pages['house'] & { screen: Extract<Screen, { kind: 'household' }> }) {
  const { id, home, menu, technical, focus } = screen
  const chooser = menu.back?.chooser
  /** The Dono whose profile is open, never a child's. */
  const owner =
    chooser &&
    !chooser.child &&
    home.members.some((m) => m.owner && m.person === chooser.person)
      ? chooser.person
      : undefined
  const shared = {
    home,
    back,
    focus,
    edit: (section: string) =>
      administer(id, {
        household: { from: { ...screen, focus: section }, section },
      }),
  }
  if (technical)
    return (
      <HouseholdTechnicalPage
        {...shared}
        viewer={chooser?.person}
        enter={
          owner && !device.television && verifiedPerson === owner
            ? enterSource(network, home.household, owner)
            : undefined
        }
        share={
          owner && device.television
            ? () =>
                administer(id, {
                  personal: owner,
                  household: {
                    from: { ...screen, focus: ENTER_WORDS.share },
                    section: ENTER_WORDS.share,
                  },
                  share: true,
                })
            : undefined
        }
      />
    )
  return (
    <HouseholdFirstPage
      {...shared}
      origin={device.origin}
      posters={chooser?.child ? 0 : device.television ? 8 : 4}
      technical={() =>
        setScreen({ ...screen, technical: true, focus: undefined })
      }
    />
  )
})
