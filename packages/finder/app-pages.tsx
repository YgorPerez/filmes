// Which file draws each screen.
import { AfterPage } from './not-opened'
import { type ReactNode } from 'react'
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
import { ExplorePage } from './explore-screen'
import { editsFilters, FilterPage } from './filter-route'
import { homePage } from './home-screen'
import { LoginPage, PairPage } from './login-screen'
import {
  AccountsPage,
  AdministrationPage,
  HouseholdPage,
} from './manage-screens'
import { type PageFrame } from './page-frame'
import { HomeOpening } from './home-opening'
import { PageSkeleton } from './page-skeleton'
import { ListRow } from './page-parts'
import { optionRowLabel } from './player-options'
import { ProfilesPage } from './profiles-screen'
import { RemotePage } from './remote-screen'
import { ReportsPage } from './reports-screen'
import { AskPage, sessionPage, SessionsPage } from './session-pages'
import { TitlePage } from './title-screen'
import { ImportPage, SitePage, SocialPage } from './tv-you-screens'
import { type App } from './use-app'
import { focusRoom, PageFrameContext } from './use-landing'
import { menuPage, PersonalPage } from './you-screen'

/** Her pages, one for each kind of screen (#2755). */
type Views = {
  [K in Screen['kind']]: (
    app: App,
    screen: Extract<Screen, { kind: K }>,
    frame: PageFrame,
  ) => ReactNode
}

/** Her pages (#2755), one for each kind of screen: the route she is on draws
 * the one it keeps. They are functions, not components, so what they read
 * outside React (the last shelf, her kept Sessões) is read on every draw.
 * Under them most are components, each drawn again only by a change of its
 * part of the state (`app-parts.ts`). */
const views: Views = {
  start: (app, screen) => {
    const shell = app.shelfShell
    return screen.shape === 'home' ? (
      <HomeOpening
        person={shell?.chooser.person}
        asOwn={!!shell && app.verifiedPerson === shell.chooser.person}
        group={!!shell && shell.viewers.length > 1}
      />
    ) : (
      <PageSkeleton
        shape={screen.shape}
        poster={screen.shape === 'grid' ? app.posters.cardWidth : app.cardWidth}
        tv={device.television}
      />
    )
  },
  login: (app, screen) => <LoginPage {...app.pages.login} screen={screen} />,
  pair: (app, screen) => <PairPage {...app.pages.pair} screen={screen} />,
  profiles: (app, screen, frame) => (
    <ProfilesPage {...app.pages.profiles} screen={screen} frame={frame} />
  ),
  error: (app, screen) => <ErrorPage {...app.pages.error} screen={screen} />,
  shelf: shelfPage,
  menu: (app, screen) => menuPage(app.pages, screen),
  you: (app, screen) => (
    <PersonalPage {...app.pages.personal} screen={screen} />
  ),
  friends: (app, screen) => (
    <PersonalPage {...app.pages.personal} screen={screen} />
  ),
  connect: (app) => <ConnectPage {...app.pages.connect} />,
  remote: (app) => <RemotePage {...app.pages.remote} />,
  social: (app, screen) => <SocialPage {...app.pages.social} screen={screen} />,
  import: (app, screen) => (
    <ImportPage {...app.pages.importing} screen={screen} />
  ),
  site: (app, screen) => <SitePage {...app.pages.site} screen={screen} />,
  device: (app, screen) => <DevicePage {...app.pages.device} screen={screen} />,
  about: (app, screen) => <AboutPage {...app.pages.about} screen={screen} />,
  reports: (app, screen) => (
    <ReportsPage {...app.pages.reports} screen={screen} />
  ),
  accounts: (app, screen) => (
    <AccountsPage {...app.pages.accounts} screen={screen} />
  ),
  administration: (app, screen) => (
    <AdministrationPage {...app.pages.administration} screen={screen} />
  ),
  household: (app, screen) => (
    <HouseholdPage {...app.pages.house} screen={screen} />
  ),
  sessions: (app, screen) => (
    <SessionsPage {...app.pages.sessions} screen={screen} />
  ),
  ask: (app, screen) => <AskPage {...app.pages.ask} screen={screen} />,
  session: (app, screen) => sessionPage(app.pages.session, screen),
  downloads: (app, screen) => (
    <DownloadsPage {...app.pages.saved} screen={screen} />
  ),
  unlock: (app, screen) => <UnlockPage {...app.pages.unlock} screen={screen} />,
  library: (app, screen) => (
    <LibraryPage {...app.pages.library} screen={screen} />
  ),
}

/** The shelf screen's pages: the filters, a title, Explorar or Início. */
function shelfPage(app: App, screen: ShelfScreen, frame: PageFrame) {
  const { film, search } = screen
  if (editsFilters(search))
    return <FilterPage {...app.pages.filters} screen={screen} search={search} />
  if (film)
    return (
      <PageFrameContext value={frame}>
        <TitlePage
          {...app.pages.title}
          screen={screen}
          film={film}
          frame={frame}
        />
      </PageFrameContext>
    )
  if (search)
    return (
      <ExplorePage {...app.pages.explore} screen={screen} search={search} />
    )
  return homePage(app, screen, frame)
}

const show = (app: App, screen: Screen, frame: PageFrame) =>
  (
    views[screen.kind] as (
      app: App,
      screen: Screen,
      frame: PageFrame,
    ) => ReactNode
  )(app, screen, frame)
/** Who watches with her, over the phone's title and over the pages of a
 * group. It is part of the page (#3416): over all of them, it came and went a
 * frame before the page it is for, which jumped. */
function together(app: App, screen: Screen) {
  if (
    !app.phone ||
    screen.kind !== 'shelf' ||
    screen.profiles.length < 2 ||
    !(screen.film || screen.viewers.length > 1)
  )
    return null
  return (
    <WatchTogether
      unlock={client.unlock}
      viewers={[
        screen.chooser,
        ...screen.viewers.filter((p) => p.person !== screen.chooser.person),
      ]}
      profiles={screen.profiles}
      apply={(viewers) => {
        const updated = app.changeGroup(screen, viewers)
        if (updated === screen) return
        if (screen.search?.filters)
          app.discoverFilms(
            { ...updated, film: undefined },
            {
              ...screen.search.filters,
              grupo: viewers
                .slice(1)
                .map((p) => p.person)
                .join(','),
            },
          )
        else if (screen.film) app.setScreen(updated)
        else {
          app.setScreen(updated)
          app.showShelf(updated)
        }
      }}
    />
  )
}

/** A page of hers as its route draws it. */
export function framed(app: App, screen: Screen, frame: PageFrame) {
  const page = scrolled(app, screen, frame)
  if (device.television) return page
  // The same shape with and without the row: the page keeps its scroll.
  return (
    <>
      {together(app, screen)}
      <View className="flex-1">{page}</View>
    </>
  )
}

/** A page in its frame (#2755), drawn by the route that keeps it: it
 * scrolls on its own, as Início and the TV's Buscar scroll their rows. */
function scrolled(app: App, screen: Screen, frame: PageFrame) {
  const { pageRoom, phone, goHome, rail, report } = app
  const page = pageOf(screen)
  const layout = layoutOf(screen)
  const compact = !['shelf', 'search', 'film'].includes(layout)
  // The vote fills the page and nothing scrolls (#3313).
  const stage = screen.kind === 'session' && app.stage === screen.id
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
    return show(app, screen, frame)
  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      ref={frame.attach}
      onScroll={frame.scrolled}
      key={device.television ? page : screen.kind}
      scrollEnabled={!stage}
      fadingEdgeLength={stage ? 0 : focusRoom}
      className="bg-canvas"
      contentContainerStyle={{
        ...(!(stage && phone) &&
          pageRoom(compact ? 'compact' : layout === 'film' ? 'film' : 'wide')),
        ...(stage ? { flex: 1 } : { flexGrow: 1 }),
        // Only the pages before her shell stand in the middle; the others
        // start at the top, so their titles never jump between them.
        justifyContent: ['login', 'pair'].includes(layout)
          ? 'center'
          : 'flex-start',
        gap: 18,
      }}
    >
      {/* The TV's rail has the logo (#3263). */}
      {!phone && !rail && (
        <Brand onHome={screen.kind === 'shelf' ? goHome : undefined} />
      )}
      <View key={page} style={stage ? { flex: 1 } : { gap: 16 }}>
        <AfterPage
          after={
            // Beside the TV's rail it is only in Você (#3424), a row of it on
            // the phone too (#2931), and a failed page has none (#3170); the
            // vote keeps it behind its •••.
            !rail &&
            !stage &&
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
            {show(app, screen, frame)}
          </PageFrameContext>
          {/* Before her profile there is no Você to reach it from. */}
          {screen.kind === 'pair' && (
            <ListRow
              title={ABOUT.title}
              onPress={() => app.setScreen({ kind: 'about', back: screen })}
            />
          )}
        </AfterPage>
      </View>
    </ScrollView>
  )
}
