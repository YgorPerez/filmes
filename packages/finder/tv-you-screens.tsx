// The pages Você opens on the TV.
import { device, network, client, liveClient, siteQr } from './app-device'
import { type Screen } from './app-screens'
import { ImportScreen } from './import-screen'
import { PersonalStatsArea } from './personal-stats-screen'
import { SiteQrScreen } from './site-links'
import { TasteScreen } from './taste-screen'
import { TASTE_WORDS } from './taste-words'
import { OwnProfile, PairedFriends, TvSocial } from './tv-social'
import { type App } from './use-app'

/** Her Perfil, Listas, Meu gosto, friends and Estatísticas. */
export function socialPage(
  app: App,
  screen: Extract<Screen, { kind: 'social' }>,
) {
  const { openPlace, setScreen, titleFrom, verifiedPerson } = app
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
        openTitle={titleFrom(screen)}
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
        openTitle={titleFrom(screen)}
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
        openTitle={titleFrom(screen)}
      />
    )
  return (
    <OwnProfile
      origin={device.origin}
      key={screen.person}
      client={client}
      person={screen.person}
      name={screen.menu.back?.chooser.name ?? screen.person}
      open={(section) => setScreen({ ...screen, section, back: screen })}
      friends={
        // The Amigos tab is only her own Conta's, on a phone.
        device.television || verifiedPerson !== screen.person
          ? () => setScreen({ ...screen, section: 'friends', back: screen })
          : undefined
      }
      back={() => setScreen(screen.menu)}
      openTitle={titleFrom(screen)}
    />
  )
}

/** Trazer as notas de outro site. */
export function importPage(
  app: App,
  screen: Extract<Screen, { kind: 'import' }>,
) {
  const { setScreen } = app
  return (
    <ImportScreen
      key={screen.profile.person}
      name={screen.profile.name}
      send={(input) =>
        network('importar', { ...input, person: screen.profile.person })
      }
      from={screen.back && TASTE_WORDS.title}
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
}

/** The QR of a page of the site. */
export function sitePage(app: App, screen: Extract<Screen, { kind: 'site' }>) {
  const { setScreen } = app
  return (
    <SiteQrScreen
      target={screen.target}
      qr={siteQr}
      back={() => setScreen(screen.menu)}
    />
  )
}
