// Você, her pages and her friends' on the phone.
import { Linking, View } from 'react-native'
import { YouMenu } from './about-screen'
import { PinPrompt, ProfileAvatar } from './access'
import { button } from './app-buttons'
import { device, pages, client, account } from './app-device'
import { type Menu, type Shortcut, type Screen } from './app-screens'
import { PersonalArea } from './personal-screens'
import { reportsOf } from './reports-screen'
import { SettingsPage, type MenuRow } from './settings-screens'
import { toast } from './toast'
import { type App } from './use-app'

/** Você, or Ajustes under it (#2972); over Você, the PIN that opens what
 * waits there (#3425). */
export function youPage(app: App, screen: Extract<Screen, { kind: 'menu' }>) {
  const chooser = screen.back?.chooser
  if (screen.unlock && chooser)
    return (
      <PinPrompt
        profile={chooser}
        television={device.television}
        unlock={client.unlock}
        cancel={app.back}
        done={() => {
          const { unlock: _, home, ...you } = screen
          const profiles = home.profiles.map((p) =>
            p.person === chooser.person ? { ...p, locked: false } : p,
          )
          app.setScreen({
            ...you,
            focus: undefined,
            home: { ...home, profiles },
          })
        }}
      />
    )
  return screen.settings ? settingsPage(app, screen) : landing(app, screen)
}

/** Her Perfil, her pages and Ajustes. */
function landing(app: App, screen: Menu) {
  const {
    back,
    downloadsFrom,
    notices,
    openHousehold,
    report,
    scanQr,
    setScreen,
    shortcut,
    switchProfile,
  } = app
  const { back: shelf, home } = screen
  const from = (focus: MenuRow) => ({ ...screen, focus })
  const to = (kind: Shortcut) => () => shortcut(screen, kind)
  return (
    <YouMenu
      name={shelf?.chooser.name}
      avatar={
        shelf && (
          <ProfileAvatar
            profile={shelf.chooser}
            size={56}
            origin={device.origin}
          />
        )
      }
      focus={screen.focus}
      back={shelf && !device.television ? undefined : back}
      waiting={
        shelf && device.television
          ? {
              shown: notices.shown,
              notices,
              see: () =>
                setScreen(
                  reportsOf(shelf.chooser.person, {
                    ...from('reports'),
                    settings: true,
                  }),
                ),
              unlock: home.profiles.find(
                (p) => p.person === shelf.chooser.person,
              )?.locked
                ? () => setScreen({ ...screen, unlock: true })
                : undefined,
            }
          : undefined
      }
      rows={{
        ...(shelf && {
          preview: to('preview'),
          taste: to('taste'),
          history: to('history'),
          lists: to('lists'),
          stats: to('stats'),
        }),
        ...(home.id && {
          household: () => openHousehold(from('household')),
        }),
        // The QR's page opens as whoever's profile is open.
        ...(shelf &&
          !device.television && {
            scan: () => scanQr(shelf.chooser.person),
          }),
        ...(device.television
          ? {
              connect: () =>
                setScreen({ kind: 'connect', back: from('connect') }),
            }
          : {
              remote: () => setScreen({ kind: 'remote', back: from('remote') }),
            }),
        downloads: () => downloadsFrom(from('downloads')),
        settings: () =>
          setScreen({ ...screen, settings: true, focus: undefined }),
        about: () => setScreen({ kind: 'about', back: from('about') }),
        report: () => report(),
      }}
    >
      {shelf && (
        <>
          {way('Trocar perfil', switchProfile)}
          {!device.television &&
            way('Sair do perfil', () => {
              void client.forget(home.household).catch(() => {})
              // The next person on a shared phone sees none of it (#2170).
              void pages.forgetPerson(shelf.chooser.person)
              switchProfile()
            })}
        </>
      )}
    </YouMenu>
  )
}

/** A way out of the profile: two of them share the line. */
const way = (text: string, action: () => void) => (
  <View className="flex-1">{button(text, action)}</View>
)

/** Ajustes: how she watches, this device and her Conta. */
function settingsPage(app: App, screen: Menu) {
  const { back, profileSettings, setScreen, verifiedPerson } = app
  const { back: shelf, home } = screen
  const from = (focus: MenuRow) => ({ ...screen, focus })
  const ownAccount =
    shelf &&
    !device.television &&
    (!verifiedPerson || verifiedPerson === shelf.chooser.person)
  return (
    <SettingsPage
      focus={screen.focus}
      back={back}
      rows={{
        ...(home.id && {
          profile: () => profileSettings(from('profile'), 'profile'),
          playback: () => profileSettings(from('playback'), 'playback'),
        }),
        device: () => setScreen({ kind: 'device', home, menu: from('device') }),
        ...(ownAccount && {
          account: () => setScreen({ kind: 'you', back: from('account') }),
        }),
        ...(shelf && {
          reports: () =>
            setScreen(reportsOf(shelf.chooser.person, from('reports'))),
        }),
        ...(shelf &&
          device.television && {
            import: () =>
              setScreen({
                kind: 'import',
                menu: from('import'),
                profile: shelf.chooser,
              }),
          }),
        ...(device.television && {
          site: () => setScreen({ kind: 'site', menu: from('site') }),
        }),
      }}
    />
  )
}

/** Her Conta, or her friends, on the phone. */
export function personalPage(
  app: App,
  screen: Extract<Screen, { kind: 'you' | 'friends' }>,
) {
  const { accountChanged, back, open, openPlace, titleFrom } = app
  return (
    <PersonalArea
      initial={screen.kind === 'you' ? screen.initial : undefined}
      from={
        screen.kind === 'you' && screen.back?.kind === 'menu'
          ? screen.initial
            ? 'Você'
            : 'Ajustes'
          : undefined
      }
      key={screen.kind}
      friendsOnly={screen.kind === 'friends'}
      visit={screen.kind === 'friends' ? screen.visit : undefined}
      viewer={
        screen.kind === 'friends'
          ? screen.back.chooser.person
          : screen.back?.kind === 'menu'
            ? screen.back.back?.chooser.person
            : undefined
      }
      {...(screen.kind === 'you' && {
        waiting: screen.waiting,
        notice: screen.notice,
      })}
      // Only a phone in no Casa has the login under Sua Conta (#3199).
      {...(screen.kind === 'you' &&
        screen.back?.kind === 'login' && {
          connect: () =>
            void open(async () => ({
              ...(await client.challenge()),
              back: { kind: 'you', back: screen.back },
            })),
        })}
      account={account}
      listen={device.television ? undefined : pages.listen}
      back={back}
      accountChanged={accountChanged}
      openTitle={titleFrom(screen)}
      explore={(filters) => openPlace({ page: 'explore', filters })}
      openUrl={(url) =>
        void Linking.openURL(url).catch(() =>
          toast('Não foi possível abrir o navegador.'),
        )
      }
    />
  )
}
