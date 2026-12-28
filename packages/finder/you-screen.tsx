// Você, her pages and her friends' on the phone.
import { memo } from 'react'
import { Linking, View } from 'react-native'
import { YouMenu } from './about-screen'
import { PinPrompt, ProfileAvatar } from './access'
import { button } from './app-buttons'
import { PairedFriends } from './tv-social'
import { device, pages, client, account, accountOf } from './app-device'
import {
  type Menu,
  type Screen,
  type ShelfScreen,
  type Shortcut,
} from './app-screens'
import { connectCasa, inNoCasa } from './no-casa'
import { PersonalArea } from './personal-screens'
import { reportsOf } from './reports-screen'
import { SettingsPage, type MenuRow } from './settings-screens'
import { toast } from './toast'
import { YouToWatch } from './to-watch-screen'
import { type Pages } from './use-app'
import { menuSource } from './watching'
import { YouFaces } from './you-faces'

type MenuProps = { screen: Menu }

/** Você, or Ajustes under it (#2972); over Você, the PIN that opens what
 * waits there (#3425). */
export function menuPage({ settings, you }: Pages, screen: Menu) {
  const chooser = screen.back?.chooser
  if (screen.unlock && chooser)
    return (
      <PinPage
        back={you.back}
        chooser={chooser}
        screen={screen}
        setScreen={you.setScreen}
      />
    )
  return screen.settings ? (
    <YouSettingsPage {...settings} screen={screen} />
  ) : (
    <YouPage {...you} screen={screen} />
  )
}

const PinPage = memo(function PinPage({
  back,
  chooser,
  screen,
  setScreen,
}: Pick<Pages['you'], 'back' | 'setScreen'> &
  MenuProps & { chooser: ShelfScreen['chooser'] }) {
  return (
    <PinPrompt
      profile={chooser}
      television={device.television}
      unlock={client.unlock}
      cancel={back}
      done={() => {
        const { unlock: _, home, ...you } = screen
        const profiles = home.profiles.map((p) =>
          p.person === chooser.person ? { ...p, locked: false } : p,
        )
        setScreen({
          ...you,
          focus: undefined,
          home: { ...home, profiles },
        })
      }}
    />
  )
})

/** Who is watching, her pages and Ajustes. */
const YouPage = memo(function YouPage({
  back,
  changeTo,
  downloadsFrom,
  household,
  notices,
  openHousehold,
  playback,
  profileSettings,
  report,
  scanQr,
  screen,
  setScreen,
  shortcut,
  switchProfile,
  verifiedPerson,
  waiting,
  watch,
  watchTogether,
}: Pages['you'] & MenuProps) {
  const { back: shelf, home } = screen
  const from = (focus: MenuRow) => ({ ...screen, focus })
  const to = (kind: Shortcut) => () => shortcut(screen, kind)
  const edit = home.id
    ? () => profileSettings(from('profile'), 'profile')
    : undefined
  // On the TV they are in the menu of her face (#3673).
  const faces = shelf && !device.television && (
    <YouFaces
      {...menuSource(shelf, () => home, {
        changeTo,
        openHousehold,
        switchProfile,
        watchTogether,
      })}
      origin={device.origin}
      edit={edit}
    />
  )
  return (
    <YouMenu
      faces={faces}
      lead={
        shelf &&
        !device.television && (
          <YouToWatch
            // Another profile's row starts over.
            key={shelf.chooser.person}
            household={household}
            playback={playback}
            screen={screen}
            setScreen={setScreen}
            shelf={shelf}
            verifiedPerson={verifiedPerson}
            watch={watch}
          />
        )
      }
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
              shown: waiting,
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
        // Beside the faces, where they are.
        profile: faces ? undefined : edit,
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
      {shelf &&
        !device.television &&
        way('Sair do perfil', () => {
          void client.forget(home.household).catch(() => {})
          // The next person on a shared phone sees none of it (#2170).
          void pages.forgetPerson(shelf.chooser.person)
          switchProfile()
        })}
    </YouMenu>
  )
})

/** A way out of the profile. */
const way = (text: string, action: () => void) => (
  <View className="flex-1">{button(text, action)}</View>
)

/** Ajustes: how she watches, this device and her Conta. */
const YouSettingsPage = memo(function YouSettingsPage({
  back,
  profileSettings,
  screen,
  setScreen,
  verifiedPerson,
}: Pages['settings'] & MenuProps) {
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
          playback: () => profileSettings(from('playback'), 'playback'),
        }),
        device: () => setScreen({ kind: 'device', home, menu: from('device') }),
        ...(ownAccount && {
          account: () => setScreen({ kind: 'you', back: from('account') }),
        }),
        // The TV leads to her phone, and connects by a code she approves. A
        // child connects nothing: on the phone she may still take out what
        // she had.
        ...(shelf &&
          (device.television ? !shelf.chooser.child : ownAccount) && {
            services: () =>
              setScreen({
                kind: 'services',
                person: shelf.chooser.person,
                id: home.id,
                menu: from('services'),
              }),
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
          ...(home.id &&
            shelf && {
              account: () => profileSettings(from('account'), 'profile'),
            }),
          site: () => setScreen({ kind: 'site', menu: from('site') }),
        }),
      }}
    />
  )
})

/** What changes the pages of a profile opened by the Casa: nothing that is of
 * the Conta on this phone. */
const openedEvents: typeof pages.listen = (listener) =>
  pages.listen((event) => {
    if (event.kind === 'refused') return
    if ('key' in event && event.key.startsWith('conta:')) return
    listener(event)
  })

/** Her Conta, or what is hers in the profile in use, on the phone. */
export const PersonalPage = memo(function PersonalPage({
  accountChanged,
  back,
  inShell,
  open,
  openPlace,
  openTitleFrom,
  posterSize,
  screen,
  verifiedPerson,
}: Pages['personal'] & {
  screen: Extract<Screen, { kind: 'you' | 'friends' }>
}) {
  if (device.television && screen.kind === 'friends' && screen.route)
    return (
      <PairedFriends
        key={screen.back.chooser.person}
        client={client}
        person={screen.back.chooser.person}
        initial={screen.route}
        back={back}
        openTitle={(id) => openTitleFrom(screen, id)}
      />
    )
  // Sua Conta is always of who signed in on this phone.
  const person =
    screen.kind === 'friends'
      ? screen.back.chooser.person
      : screen.initial?.person
  const reads =
    person === undefined ? account : accountOf(person, verifiedPerson)
  const own = reads === account
  const route = screen.kind === 'friends' ? screen.route : undefined
  return (
    <PersonalArea
      initial={screen.kind === 'you' ? screen.initial : undefined}
      from={
        screen.kind === 'you' && screen.back?.kind === 'menu'
          ? screen.initial
            ? 'Você'
            : 'Ajustes'
          : route && screen.back?.kind === 'shelf'
            ? screen.back.film?.title
            : undefined
      }
      key={`${screen.kind}:${own ? '' : person}:${JSON.stringify(route)}`}
      route={route}
      opened={!own}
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
      {...(inNoCasa(screen) && {
        connect: connectCasa(open, screen.back),
        toWatch: {
          posterSize,
          title: ({ id, kind }) =>
            openPlace({
              page: 'site',
              path: (kind === 'show' ? '/serie/' : '/filme/') + id,
            }),
          explore: () => openPlace({ page: 'site', path: '/explorar' }),
        },
      })}
      account={reads}
      listen={own ? pages.listen : openedEvents}
      back={back}
      accountChanged={accountChanged}
      openTitle={inShell ? (id) => openTitleFrom(screen, id) : undefined}
      explore={(filters) => openPlace({ page: 'explore', filters })}
      openUrl={(url) =>
        void Linking.openURL(url).catch(() =>
          toast('Não foi possível abrir o navegador.'),
        )
      }
    />
  )
})
