// The root of the app: the page she sees goes to its route, and over it
// what no page owns. Each page has a file of its own (`app-pages.tsx`).
// The site's Tailwind classes on the phone and the TV (#2150).
import './global.css'
import { type ReactNode, useState } from 'react'
import { View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { WatchTogether } from './access'
import { device, client } from './app-device'
import { framed } from './app-pages'
import { type Screen } from './app-screens'
import { Navigation } from './cinema'
import { InvitationScreen } from './invitation-screen'
import { WaysOut } from './not-opened'
import { offlineNote } from './page-cache'
import { pageFrame } from './page-frame'
import { Palette } from './palette'
import { PhoneRemote } from './phone-header'
import { PlaybackTermsScreen } from './playback-terms-screen'
import { Questions } from './questions'
import { Routes, Transient, type FinderRoutes } from './route-page'
import { inShellPath } from './routes'
import { useApp } from './use-app'
import { viewerTheme, viewingScreen } from './viewer-theme'
import { ViewportRoot } from './viewport-root'

/** The app under Expo Router's root layout (#2755): her screen and what it
 * opens over the route tree in `children`, whose routes draw her pages. */
export function FinderApp({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets()
  return (
    <ViewportRoot insets={insets}>
      <Finder>{children}</Finder>
    </ViewportRoot>
  )
}

function Finder({ children }: { children: ReactNode }) {
  const app = useApp()
  const {
    cardWidth,
    changeGroup,
    discoverFilms,
    downloads,
    goHome,
    household,
    invitation,
    leaveUnopened,
    navigation,
    offline,
    phone,
    playbackTerms,
    preference,
    rail,
    report,
    screen,
    segments,
    setScreen,
    shelfShell,
    showShelf,
    shownPath,
    system,
    tab,
    tabs,
    tvSearch,
  } = app
  const shellTabs = tab && shelfShell && (
    <Navigation
      vertical={rail}
      labels={rail}
      current={tvSearch ? 'search' : tab}
      items={navigation(shelfShell)}
    />
  )
  const remote = phone && shelfShell && (
    <PhoneRemote
      onHome={goHome}
      film={
        screen.kind === 'shelf' && screen.film?.kind !== 'show'
          ? screen.film
          : undefined
      }
      household={household}
      closed={shelfShell.playback === false}
      beforeCast={(cast) =>
        playbackTerms.ask(household, [shelfShell.chooser.person], cast)
      }
      key={shelfShell.chooser.person}
      person={shelfShell.chooser.person}
      viewer={shelfShell.chooser.name}
    />
  )
  // A page on its way or one that failed has no path of its own: it stands
  // over the page she is on, in the shell when she is in it (#2148).
  const [transientFrame] = useState(pageFrame)
  const transient =
    shownPath === undefined && framed(app, screen, transientFrame)
  const inShell = !!shelfShell && segments[0] === '(abas)'
  // The native stack takes a moment to draw her shell after Perfis: until
  // then Perfis' route shows what came last, not its page again (#2709).
  const [onItsWay, setOnItsWay] = useState<Screen>()
  if (shownPath === undefined && screen !== onItsWay) setOnItsWay(screen)
  else if (shownPath && !inShellPath(shownPath) && onItsWay)
    setOnItsWay(undefined)
  // A kept Início opens with no page on its way before it.
  const taken: Screen | undefined =
    shownPath && inShellPath(shownPath)
      ? (onItsWay ?? {
          kind: 'start',
          shape: shownPath === '/' ? 'home' : 'list',
          shelves: false,
        })
      : onItsWay
  const routes: FinderRoutes = {
    path: shownPath,
    screen,
    onItsWay: taken,
    framed: (screen: Screen, frame) => framed(app, screen, frame),
    transient: transient || undefined,
    inShell,
    chrome: {
      rail: rail && shellTabs,
      tabs: tabs && shellTabs,
      offline: offline && tab ? offlineNote(offline) : undefined,
    },
  }
  return (
    <Palette
      dark={
        (viewerTheme(viewingScreen(device.television, screen), preference) ??
          system) === 'dark'
      }
      tabBar={!!shellTabs && tabs && inShell}
    >
      {invitation.start !== null && (
        <InvitationScreen
          key={invitation.start}
          initial={invitation.start}
          origin={device.origin}
          send={(data) =>
            device
              .call('convite', JSON.stringify(data))
              .then((raw) => JSON.parse(raw))
          }
          tv={device.television}
          posterWidth={cardWidth}
          report={report}
          exit={invitation.exit}
        />
      )}
      {playbackTerms.asking && (
        <PlaybackTermsScreen
          terms={playbackTerms.asking.terms}
          name={
            shelfShell?.profiles.find(
              (p) => p.person === playbackTerms.asking?.person,
            )?.name ?? playbackTerms.asking.person
          }
          tv={device.television}
          accept={playbackTerms.accept}
          decline={playbackTerms.decline}
        />
      )}
      {remote}
      {phone &&
        screen.kind === 'shelf' &&
        screen.profiles.length > 1 &&
        (screen.film || screen.viewers.length > 1) && (
          <WatchTogether
            unlock={client.unlock}
            viewers={[
              screen.chooser,
              ...screen.viewers.filter(
                (p) => p.person !== screen.chooser.person,
              ),
            ]}
            profiles={screen.profiles}
            apply={(viewers) => {
              const updated = changeGroup(screen, viewers)
              if (updated === screen) return
              if (screen.search?.filters)
                discoverFilms(
                  { ...updated, film: undefined },
                  {
                    ...screen.search.filters,
                    grupo: viewers
                      .slice(1)
                      .map((p) => p.person)
                      .join(','),
                  },
                )
              else if (screen.film) setScreen(updated)
              else {
                setScreen(updated)
                showShelf(updated)
              }
            }}
          />
        )}
      <WaysOut value={{ home: leaveUnopened, downloads }}>
        {/* An absolute page ignores the padding that keeps clear of the
         * system bars: this box is already inside it (#3170). */}
        <View className="flex-1">
          <Routes value={routes}>{children}</Routes>
          {transient && !inShell && <Transient>{transient}</Transient>}
        </View>
      </WaysOut>
      <Questions />
    </Palette>
  )
}
