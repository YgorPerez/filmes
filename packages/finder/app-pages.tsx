// Which file draws each screen.
import { AfterPage } from './not-opened'
import { memo, type ReactNode } from 'react'
import { ScrollView, View } from 'react-native'
import { ABOUT } from './about-words'
import { AboutPage } from './about-screen'
import { WatchTogether } from './access'
import { client, device } from './app-device'
import { pageOf, layoutOf, type ShelfScreen, type Screen } from './app-screens'
import { Brand } from './cinema'
import { ConnectPage } from './connect-screen'
import { DevicePage } from './device-screen'
import { DownloadsPage, LibraryPage, UnlockPage } from './downloads-screen'
import { ErrorPage } from './error-screen'
import { FacetPage } from './facet-screen'
import { ExplorePage } from './explore-screen'
import { editsFilters, FilterPage } from './filter-route'
import { homePage } from './home-screen'
import { LoginPage, PairPage } from './login-screen'
import {
  AccountsPage,
  AdministrationPage,
  HouseholdPage,
} from './manage-screens'
import { NamePage } from './name-screen'
import { type PageFrame } from './page-frame'
import { HomeOpening } from './home-opening'
import { PageSkeleton } from './page-skeleton'
import { ListRow } from './page-parts'
import { optionRowLabel } from './player-options'
import { inNoCasa } from './no-casa'
import { ProfilesPage } from './profiles-screen'
import { RemotePage } from './remote-screen'
import { ReportsPage } from './reports-screen'
import { ServicesPage } from './services-page'
import { AskPage, sessionPage, SessionsPage } from './session-pages'
import { SimilarFilters } from './similar-screen'
import { similarOn } from './similar-list'
import { TitlePage } from './title-screen'
import { ToWatchPage } from './to-watch-screen'
import { ImportPage, SitePage, SocialPage } from './tv-you-screens'
import { type Pages } from './use-app'
import { focusRoom, PageFrameContext } from './use-landing'
import { pageRoom, posterGrid } from './viewport'
import { menuPage, PersonalPage } from './you-screen'

/** Her pages, one for each kind of screen (#2755). */
type Views = {
  [K in Screen['kind']]: (
    pages: Pages,
    screen: Extract<Screen, { kind: K }>,
    frame: PageFrame,
  ) => ReactNode
}

/** Her pages (#2755), one for each kind of screen: the route she is on draws
 * the one it keeps. They are functions, not components, so what they read
 * outside React (the last shelf, her kept Sessões) is read on every draw.
 * Under them each is a component, drawn again only by a change of its part of
 * the state (`app-parts.ts`). */
const views: Views = {
  start: (pages, screen) => <StartPage {...pages.start} screen={screen} />,
  login: (pages, screen) => <LoginPage {...pages.login} screen={screen} />,
  pair: (pages, screen) => <PairPage {...pages.pair} screen={screen} />,
  profiles: (pages, screen, frame) => (
    <ProfilesPage {...pages.profiles} screen={screen} frame={frame} />
  ),
  error: (pages, screen) => <ErrorPage {...pages.error} screen={screen} />,
  shelf: shelfPage,
  facet: (pages, screen) => <FacetPage {...pages.facet} screen={screen} />,
  name: (pages, screen) => (
    <NamePage key={screen.id} {...pages.name} screen={screen} />
  ),
  menu: menuPage,
  you: (pages, screen) => <PersonalPage {...pages.personal} screen={screen} />,
  friends: (pages, screen) => (
    <PersonalPage {...pages.personal} screen={screen} />
  ),
  toWatch: (pages, screen) => (
    <ToWatchPage {...pages.toWatch} screen={screen} />
  ),
  connect: (pages) => <ConnectPage {...pages.connect} />,
  remote: (pages, screen) => <RemotePage {...pages.remote} screen={screen} />,
  social: (pages, screen) => <SocialPage {...pages.social} screen={screen} />,
  import: (pages, screen) => (
    <ImportPage {...pages.importing} screen={screen} />
  ),
  site: (pages, screen) => <SitePage {...pages.site} screen={screen} />,
  device: (pages, screen) => <DevicePage {...pages.device} screen={screen} />,
  about: (pages, screen) => <AboutPage {...pages.about} screen={screen} />,
  reports: (pages, screen) => (
    <ReportsPage {...pages.reports} screen={screen} />
  ),
  services: (pages, screen) => (
    <ServicesPage {...pages.services} screen={screen} />
  ),
  accounts: (pages, screen) => (
    <AccountsPage {...pages.accounts} screen={screen} />
  ),
  administration: (pages, screen) => (
    <AdministrationPage {...pages.administration} screen={screen} />
  ),
  household: (pages, screen) => (
    <HouseholdPage {...pages.house} screen={screen} />
  ),
  sessions: (pages, screen) => (
    <SessionsPage {...pages.sessions} screen={screen} />
  ),
  ask: (pages, screen) => <AskPage {...pages.ask} screen={screen} />,
  session: (pages, screen) => sessionPage(pages.session, screen),
  downloads: (pages, screen) => (
    <DownloadsPage {...pages.saved} screen={screen} />
  ),
  unlock: (pages, screen) => <UnlockPage {...pages.unlock} screen={screen} />,
  library: (pages, screen) => (
    <LibraryPage {...pages.library} screen={screen} />
  ),
}

/** The shelf screen's pages: the filters, a title, Explorar or Início. */
function shelfPage(pages: Pages, screen: ShelfScreen, frame: PageFrame) {
  const { film, search } = screen
  const similar = similarOn(screen)
  if (similar?.editing)
    return (
      <SimilarFilters {...pages.filters} screen={screen} search={similar} />
    )
  if (editsFilters(search))
    return <FilterPage {...pages.filters} screen={screen} search={search} />
  if (film)
    return (
      <PageFrameContext value={frame}>
        <TitlePage {...pages.title} screen={screen} film={film} />
      </PageFrameContext>
    )
  if (search) {
    const explore = (
      <ExplorePage {...pages.explore} screen={screen} search={search} />
    )
    return device.television && !search.filters ? (
      <PageFrameContext value={frame}>{explore}</PageFrameContext>
    ) : (
      explore
    )
  }
  const { verifiedPerson } = pages.around
  return homePage(
    pages.home,
    screen,
    frame,
    verifiedPerson === screen.chooser.person,
  )
}

const show = (pages: Pages, screen: Screen, frame: PageFrame) =>
  (
    views[screen.kind] as (
      pages: Pages,
      screen: Screen,
      frame: PageFrame,
    ) => ReactNode
  )(pages, screen, frame)

/** The skeleton of a page on its way. */
const StartPage = memo(function StartPage({
  cardWidth,
  group,
  posterSize,
  screen,
  verifiedPerson,
  viewer,
  width,
}: Pages['start'] & { screen: Extract<Screen, { kind: 'start' }> }) {
  const { television } = device
  return screen.shape === 'home' ? (
    <HomeOpening
      person={viewer}
      asOwn={viewer !== undefined && verifiedPerson === viewer}
      group={group}
    />
  ) : (
    <PageSkeleton
      shape={screen.shape}
      poster={
        screen.shape === 'grid'
          ? posterGrid(width, television, posterSize).cardWidth
          : cardWidth
      }
      tv={television}
    />
  )
})

/** Who watches with her, over the phone's title and over the pages of a
 * group. It is part of the page (#3416): over all of them, it came and went a
 * frame before the page it is for, which jumped. */
const Together = memo(function Together({
  changeGroup,
  discoverFilms,
  screen,
  setScreen,
  showShelf,
}: Pages['together'] & { screen: ShelfScreen }) {
  return (
    <WatchTogether
      unlock={client.unlock}
      viewers={[
        screen.chooser,
        ...screen.viewers.filter((p) => p.person !== screen.chooser.person),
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
  )
})

const hasGroupRow = (screen: Screen): screen is ShelfScreen =>
  screen.kind === 'shelf' &&
  screen.profiles.length > 1 &&
  !similarOn(screen)?.editing &&
  (!!screen.film || screen.viewers.length > 1)

/** A page of hers as its route draws it. */
export function framed(pages: Pages, screen: Screen, frame: PageFrame) {
  const page = scrolled(pages, screen, frame)
  if (device.television) return page
  // The same shape with and without the row: the page keeps its scroll.
  return (
    <>
      {pages.around.phone && hasGroupRow(screen) && (
        <Together {...pages.together} screen={screen} />
      )}
      <View className="flex-1">{page}</View>
    </>
  )
}

/** A page in its frame (#2755), drawn by the route that keeps it: it
 * scrolls on its own, as Início and the TV's Buscar scroll their rows. */
function scrolled(pages: Pages, screen: Screen, frame: PageFrame) {
  const { phone, goHome, inShell, rail, report, setScreen, stage, width } =
    pages.around
  const page = pageOf(screen)
  const layout = layoutOf(screen)
  const compact = !['shelf', 'search', 'film', 'toWatch'].includes(layout)
  // The vote fills the page and nothing scrolls (#3313).
  const voting = screen.kind === 'session' && stage === screen.id
  // The filters keep their foot under what scrolls (#2770).
  // Quem vai assistir? keeps Continuar under what scrolls, too (#3312).
  // Início's skeleton has the hero's edges (#2943).
  if (
    (screen.kind === 'start' && screen.shape === 'home') ||
    page === 'shelf' ||
    page === 'filters' ||
    page === 'remote' ||
    page === 'profiles' ||
    page === 'ask' ||
    (screen.kind === 'shelf' && screen.film) ||
    (device.television &&
      page === 'search' &&
      screen.kind === 'shelf' &&
      !screen.search?.filters)
  )
    return show(pages, screen, frame)
  return (
    <ScrollView
      testID={
        device.television && page === 'search' && screen.kind === 'shelf'
          ? 'explore'
          : undefined
      }
      keyboardShouldPersistTaps="handled"
      ref={frame.attach}
      onScroll={frame.scrolled}
      key={device.television ? page : screen.kind}
      scrollEnabled={!voting}
      fadingEdgeLength={voting ? 0 : focusRoom}
      className="bg-canvas"
      contentContainerStyle={{
        ...(!(voting && phone) &&
          pageRoom(
            width,
            device.television,
            compact ? 'compact' : layout === 'film' ? 'film' : 'wide',
          )),
        ...(voting ? { flex: 1 } : { flexGrow: 1 }),
        // Only the pages before her shell stand in the middle; the others
        // start at the top, so their titles never jump between them.
        justifyContent: ['login', 'pair'].includes(layout)
          ? 'center'
          : 'flex-start',
        gap: 18,
      }}
    >
      {/* The TV's rail has the logo (#3263). On the phone only the pages
       * before her shell have it (#3686), and Sua Conta until she signs in. */}
      {(device.television ? !rail : !inShell && !inNoCasa(screen)) && (
        <Brand onHome={screen.kind === 'shelf' ? goHome : undefined} />
      )}
      <View key={page} style={voting ? { flex: 1 } : { gap: 16 }}>
        <AfterPage
          after={
            // Beside the TV's rail it is only in Você (#3424), a row of it on
            // the phone too (#2931), and a failed page has none (#3170); the
            // vote keeps it behind its •••.
            !rail &&
            !voting &&
            screen.kind !== 'start' &&
            screen.kind !== 'login' &&
            (screen.kind !== 'menu' || screen.settings) && (
              <ListRow
                title={optionRowLabel('report')}
                onPress={() => report()}
              />
            )
          }
        >
          <PageFrameContext value={frame}>
            {show(pages, screen, frame)}
          </PageFrameContext>
          {/* Before her profile there is no Você to reach it from. */}
          {screen.kind === 'pair' && (
            <ListRow
              title={ABOUT.title}
              onPress={() => setScreen({ kind: 'about', back: screen })}
            />
          )}
        </AfterPage>
      </View>
    </ScrollView>
  )
}
