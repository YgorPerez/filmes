// Você, her pages and her friends' on the phone.
import { Linking } from 'react-native'
import { YouMenu } from './about-screen'
import { ProfileAvatar } from './access'
import { button } from './app-buttons'
import { device, pages, client, account } from './app-device'
import { type Shortcut, type Screen } from './app-screens'
import { PersonalArea } from './personal-screens'
import { type MenuRow } from './settings-screens'
import { toast } from './toast'
import { type App } from './use-app'

/** Você: her pages and her settings. */
export function youPage(app: App, screen: Extract<Screen, { kind: 'menu' }>) {
  const {
    administer,
    back,
    profileSettings,
    setScreen,
    shortcut,
    switchProfile,
    verifiedPerson,
  } = app
  const { back: shelf, home } = screen
  const from = (focus: MenuRow) => ({ ...screen, focus })
  const to = (kind: Shortcut) => () => shortcut(screen, kind)
  const ownAccount =
    shelf &&
    !device.television &&
    (!verifiedPerson || verifiedPerson === shelf.chooser.person)
  return (
    <YouMenu
      name={shelf?.chooser.name}
      avatar={
        shelf && (
          <ProfileAvatar
            profile={shelf.chooser}
            size={72}
            origin={device.origin}
          />
        )
      }
      focus={screen.focus}
      back={back}
      rows={{
        ...(shelf && {
          taste: to('taste'),
          history: to('history'),
          lists: to('lists'),
          stats: to('stats'),
          review: to('review'),
          preview: to('preview'),
          friends: to('friends'),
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
        profile: () => profileSettings(from('profile')),
        device: () => setScreen({ kind: 'device', home, menu: from('device') }),
        ...(home.id && {
          household: () => administer(home.id!, undefined, from('household')),
        }),
        ...(ownAccount && {
          account: () => setScreen({ kind: 'you', back: from('account') }),
        }),
        ...(device.television && {
          site: () => setScreen({ kind: 'site', menu: from('site') }),
        }),
        about: () => setScreen({ kind: 'about', back: from('about') }),
      }}
    >
      {shelf && button('Trocar perfil', switchProfile)}
      {shelf &&
        !device.television &&
        button('Sair do perfil', () => {
          void client.forget(home.household).catch(() => {})
          // The next person on a shared phone sees none of it (#2170).
          void pages.forgetPerson(shelf.chooser.person)
          switchProfile()
        })}
    </YouMenu>
  )
}

/** Her Conta, or her friends, on the phone. */
export function personalPage(
  app: App,
  screen: Extract<Screen, { kind: 'you' | 'friends' }>,
) {
  const { accountChanged, back, titleFrom } = app
  return (
    <PersonalArea
      initial={screen.kind === 'you' ? screen.initial : undefined}
      key={screen.kind}
      friendsOnly={screen.kind === 'friends'}
      viewer={
        screen.kind === 'friends'
          ? screen.back.chooser.person
          : screen.back?.kind === 'menu'
            ? screen.back.back?.chooser.person
            : undefined
      }
      account={account}
      listen={device.television ? undefined : pages.listen}
      back={back}
      accountChanged={accountChanged}
      openTitle={titleFrom(screen)}
      openUrl={(url) =>
        void Linking.openURL(url).catch(() =>
          toast('Não foi possível abrir o navegador.'),
        )
      }
    />
  )
}
