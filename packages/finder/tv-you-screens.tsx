// The pages Você opens on the TV.
import { memo, useMemo } from 'react'
import {
  account,
  accountOf,
  device,
  network,
  client,
  liveClient,
  openSource,
  siteQr,
} from './app-device'
import { type Screen } from './app-screens'
import { ImportScreen } from './import-screen'
import { MAL_EXPORT, SERVICES_WORDS } from './service-connections'
import { PersonalStatsArea } from './personal-stats-screen'
import { SiteQrScreen } from './site-links'
import { TasteScreen } from './taste-screen'
import { TASTE_WORDS } from './taste-words'
import { OwnProfile, PairedFriends, TvSocial } from './tv-social'
import { type Pages } from './use-app'

/** Her Perfil, Listas, Meu gosto, friends and Estatísticas. */
export const SocialPage = memo(function SocialPage({
  inShell,
  openPlace,
  openTitleFrom,
  screen,
  setScreen,
  verifiedPerson,
}: Pages['social'] & { screen: Extract<Screen, { kind: 'social' }> }) {
  const openTitle = inShell
    ? (id: string) => openTitleFrom(screen, id)
    : undefined
  // On the phone the Perfil reads and acts as the profile in use (#3680).
  const social = useMemo(
    () =>
      device.television
        ? client
        : {
            ...client,
            friends: (person: string) => accountOf(person, verifiedPerson),
          },
    [verifiedPerson],
  )
  if (screen.section === 'taste')
    return (
      <TasteScreen
        key={screen.person}
        person={screen.person}
        name={screen.menu.back?.chooser.name ?? screen.person}
        client={liveClient}
        back={() => setScreen(screen.menu)}
        bring={() => {
          const profile = screen.menu.back?.chooser
          if (profile)
            setScreen({
              kind: 'import',
              menu: screen.menu,
              profile,
              back: screen,
            })
        }}
      />
    )
  if (screen.section === 'friends')
    return (
      <PairedFriends
        key={screen.person}
        person={screen.person}
        client={client}
        back={() => setScreen(screen.back ?? screen.menu)}
        openTitle={openTitle}
      />
    )
  if (screen.section === 'stats')
    return (
      <PersonalStatsArea
        key={screen.person}
        tv={{
          person: screen.person,
          read: liveClient.socialStats,
          pages: liveClient.socialStatsPages,
          review: liveClient.socialReview,
          householdStats: liveClient.socialHouseholdStats,
        }}
        place={screen}
        openTitle={openTitle}
        explore={(filters) => openPlace({ page: 'explore', filters })}
        back={() => setScreen(screen.menu)}
      />
    )
  if (screen.section !== 'preview')
    return (
      <TvSocial
        origin={device.origin}
        section={screen.section}
        key={screen.person}
        client={client}
        person={screen.person}
        from={screen.back ? 'Perfil' : 'Você'}
        back={() => setScreen(screen.back ?? screen.menu)}
        openTitle={openTitle}
      />
    )
  return (
    <OwnProfile
      origin={device.origin}
      key={screen.person}
      client={social}
      person={screen.person}
      name={screen.menu.back?.chooser.name ?? screen.person}
      open={(section) => setScreen({ ...screen, section, back: screen })}
      friends={
        // The phone has a tab for it.
        device.television
          ? () => setScreen({ ...screen, section: 'friends', back: screen })
          : undefined
      }
      back={() => setScreen(screen.menu)}
      openTitle={openTitle}
    />
  )
})

/** Trazer as notas de outro site. */
export const ImportPage = memo(function ImportPage({
  screen,
  setScreen,
}: Pages['importing'] & { screen: Extract<Screen, { kind: 'import' }> }) {
  return (
    <ImportScreen
      key={screen.profile.person}
      name={screen.profile.name}
      send={(input) =>
        // Her services are of her own Conta, which may be in no Casa.
        screen.myAnimeList
          ? account.importFile(screen.profile.person, input)
          : network('importar', { ...input, person: screen.profile.person })
      }
      from={
        screen.myAnimeList
          ? SERVICES_WORDS.title
          : screen.back && TASTE_WORDS.title
      }
      openMyAnimeList={screen.myAnimeList && (() => openSource(MAL_EXPORT))}
      back={() => setScreen(screen.back ?? screen.menu)}
      history={() =>
        setScreen({
          kind: 'social',
          section: 'history',
          person: screen.profile.person,
          menu: screen.menu,
        })
      }
      web={() => setScreen({ kind: 'site', menu: screen.menu })}
    />
  )
})

/** The QR of a page of the site. */
export const SitePage = memo(function SitePage({
  screen,
  setScreen,
}: Pages['site'] & { screen: Extract<Screen, { kind: 'site' }> }) {
  return (
    <SiteQrScreen
      target={screen.target}
      qr={siteQr}
      back={() => setScreen(screen.menu)}
    />
  )
})
