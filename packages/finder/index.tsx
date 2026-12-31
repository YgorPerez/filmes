// The root of the app: the page she sees goes to its route, and over it
// what no page owns. Each page has a file of its own (`app-pages.tsx`).
// The site's Tailwind classes on the phone and the TV (#2150).
import './global.css'
import { type ReactNode, useState } from 'react'
import { imageAddress, ReasonImages } from './reason-images'
import { View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { EpisodeComments } from './episode-comments'
import { device, drafts, network, openWeb } from './app-device'
import {
  tvLink,
  useFollowTvs,
  usePlayerToTv,
  useTvLink,
  useTvNotice,
} from './app-remote'
import { framed } from './app-pages'
import { SendTitle } from './send-title-sheet'
import { type Screen } from './app-screens'
import { Navigation } from './cinema'
import { phoneShell } from './launch-shell'
import { nobodyIn } from './loading'
import { whoWatches } from './profile-change'
import { leaveByLink } from './household-leave'
import { leavingAs } from './household-link-flow'
import { HouseholdLinkScreen } from './household-link-screen'
import { TV_GUIDE_PATH } from './tv-guide'
import { InvitationScreen } from './invitation-screen'
import { WaysOut } from './not-opened'
import { offlineNote } from './page-cache'
import { holdHint, HOLD_KEY, HOLD_OK } from './hold-hint'
import { EXIT_HINT } from './last-viewers'
import { pageFrame } from './page-frame'
import { Palette } from './palette'
import { RailFace } from './profile-menu-view'
import { launchTabs, PhoneTabs } from './phone-tabs'
import { PlaybackTermsScreen } from './playback-terms-screen'
import { Questions } from './questions'
import { Announcements } from './announcements'
import { Routes, type FinderRoutes } from './phone-page'
import { Transient, UnderPage } from './route-page'
import { inShellPath } from './routes'
import { TvBar } from './tv-bar'
import { TvShell } from './tv-shell'
import { useApp } from './use-app'
import { HoldHintContext, useHoldHint } from './use-hold-hint'
import { useLaunchShell } from './use-launch-shell'
import { viewerTheme, viewingScreen } from './viewer-theme'
import { ViewportRoot } from './viewport-root'
import { tvBar } from './watch-on-tv'
import { watching } from './watching'

const holding = holdHint({
  read: () => network('catalogo-local', { key: HOLD_KEY }),
  write: (memory) => network('catalogo-local', { key: HOLD_KEY, memory }),
})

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

/** The bar of her open TVs. One TV is taken on the way in; with several,
 * the remote asks which. */
function OpenTvs({ openRemote }: { openRemote: () => void }) {
  const bar = tvBar(useTvLink())
  if (!bar) return null
  const { title, detail, take } = bar
  return (
    <TvBar
      title={title}
      detail={detail}
      open={() => {
        if (take !== undefined) tvLink.control(take)
        openRemote()
      }}
    />
  )
}

function Finder({ children }: { children: ReactNode }) {
  const {
    beside,
    cardWidth,
    conversation,
    downloads,
    enterHousehold,
    exiting,
    heading,
    householdLink,
    invitation,
    leaveUnopened,
    navigation,
    offline,
    openRemote,
    owner,
    pages,
    phone,
    playbackTerms,
    preference,
    profileMenu,
    rail,
    report,
    screen,
    segments,
    stage,
    shelfShell,
    shownPath,
    backs,
    system,
    tab,
    tvSearch,
  } = useApp()
  // The phone's vote has the whole screen, with no chrome (#3313).
  const voting = phone && screen.kind === 'session' && stage === screen.id
  const follower = device.television ? undefined : shelfShell
  useFollowTvs(follower?.household, follower?.chooser.person)
  useTvNotice(screen.kind === 'remote')
  usePlayerToTv(openRemote)
  const launching = useLaunchShell(screen)
  const chrome = phoneShell({
    screen,
    shell: !!shelfShell,
    tab: !!tab,
    launching,
  })
  const menu = device.television && tab && shelfShell && (
    <Navigation
      vertical={rail}
      // While her first Início comes there is nothing on the page yet: the
      // remote waits for it, and does not open the menu.
      still={screen.kind === 'start' && !!screen.shell}
      current={tvSearch ? 'search' : tab}
      items={navigation(shelfShell)}
      face={
        rail
          ? (item) => (
              <RailFace
                {...item}
                origin={device.origin}
                viewers={watching(shelfShell)}
                menu={profileMenu(shelfShell)}
              />
            )
          : undefined
      }
    />
  )
  // A page on its way or one that failed has no path of its own: it stands
  // over the page she is on, in the shell when she is in it (#2148).
  const [transientFrame] = useState(pageFrame)
  const transient =
    !device.television &&
    shownPath === undefined &&
    // The first frame waits for the device to say whether her shell is in it.
    launching !== undefined &&
    framed(pages, screen, transientFrame)
  const leaving =
    householdLink.step?.step === 'invite' && householdLink.step.leaves
      ? leavingAs(screen.kind, shelfShell?.chooser.person)
      : null
  const inShell =
    (!!shelfShell || chrome === 'still') && segments[0] === '(abas)'
  // The router comes to her shell a drawing after Perfis: until then Perfis'
  // route shows what came last, not its page again (#2709).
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
  const covered = !!playbackTerms.asking || invitation.start !== null
  // Only Início with titles runs under the TV's menu (`beside`).
  const holds = useHoldHint(
    holding,
    rail &&
      !beside &&
      screen.kind === 'shelf' &&
      !covered &&
      !householdLink.step,
  )
  const hint = (exiting && !covered && EXIT_HINT) || (holds && HOLD_OK)
  const tabBar = !device.television && !!chrome && !voting
  const note = offline && tab && !voting ? offlineNote(offline) : undefined
  const routes: FinderRoutes = {
    path: shownPath,
    owner,
    screen,
    onItsWay: taken,
    framed: (screen: Screen, frame) => framed(pages, screen, frame),
    transient: transient || undefined,
    nobody: nobodyIn(screen),
    inShell,
    chrome: {
      tabs: tabBar && (
        <PhoneTabs
          still={chrome === 'still'}
          early={chrome === 'still' && !!launching}
          current={tab || 'today'}
          heading={heading || 'today'}
          origin={device.origin}
          items={
            shelfShell ? navigation(shelfShell) : launchTabs(launching ?? {})
          }
        >
          <OpenTvs openRemote={openRemote} />
        </PhoneTabs>
      ),
      offline: note,
    },
  }
  return (
    <Palette
      dark={
        voting ||
        (viewerTheme(viewingScreen(device.television, screen), preference) ??
          system) === 'dark'
      }
      tabBar={tabBar && inShell}
      stage={voting}
    >
      {conversation && (
        <EpisodeComments {...conversation} television={device.television} />
      )}
      {invitation.start !== null && (
        <InvitationScreen
          key={invitation.start}
          initial={invitation.start}
          browse={(path) => device.call('navegador', JSON.stringify({ path }))}
          send={(data) =>
            device
              .call('convite', JSON.stringify(data))
              .then((raw) => JSON.parse(raw))
          }
          tv={device.television}
          posterWidth={cardWidth}
          drafts={drafts}
          report={report}
          exit={invitation.exit}
        />
      )}
      {householdLink.step && (
        <HouseholdLinkScreen
          step={householdLink.step}
          television={device.television}
          waiting={leaving === 'wait'}
          enter={() => {
            const enter = () => void enterHousehold()
            if (!leaving) return enter()
            leaveByLink(leaving, device.television, network, enter)
          }}
          again={householdLink.again}
          guide={() => {
            householdLink.close()
            openWeb(TV_GUIDE_PATH)
          }}
          close={householdLink.close}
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
      <WaysOut value={{ home: leaveUnopened, downloads }}>
        {/* An absolute page ignores the padding that keeps clear of the
         * system bars: this box is already inside it (#3170). */}
        <ReasonImages value={imageAddress(device.origin)}>
          <View className="flex-1">
            {device.television && (
              <HoldHintContext value={holding}>
                <TvShell
                  path={shownPath}
                  screen={screen}
                  beside={beside}
                  nobody={nobodyIn(screen)}
                  whose={whoWatches(shelfShell)}
                  backs={backs}
                  draw={(screen, frame) => framed(pages, screen, frame)}
                  menu={rail && menu}
                  offline={note}
                  hint={hint || undefined}
                />
              </HoldHintContext>
            )}
            <Routes value={routes}>
              <UnderPage covered={!!transient && !inShell}>
                {children}
              </UnderPage>
            </Routes>
            {transient && !inShell && <Transient>{transient}</Transient>}
          </View>
        </ReasonImages>
      </WaysOut>
      <Announcements />
      <Questions />
      {!device.television && <SendTitle />}
    </Palette>
  )
}
