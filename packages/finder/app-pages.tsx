// Which file draws each screen.
import { AfterPage } from './not-opened'
import { type ReactNode } from 'react'
import { ScrollView, View } from 'react-native'
import { ABOUT } from './about-words'
import { aboutPage } from './about-screen'
import { device } from './app-device'
import { pageOf, layoutOf, type ShelfScreen, type Screen } from './app-screens'
import { Brand } from './cinema'
import { connectPage } from './connect-screen'
import { devicePage } from './device-screen'
import { downloadsPage, unlockPage, libraryPage } from './downloads-screen'
import { errorPage } from './error-screen'
import { explorePage } from './explore-screen'
import { editsFilters, filterPage } from './filter-route'
import { homePage } from './home-screen'
import { householdPage } from './household-screen'
import { loginPage, pairPage } from './login-screen'
import { accountsPage, administrationPage } from './manage-screens'
import { type PageFrame } from './page-frame'
import { PageSkeleton } from './page-skeleton'
import { ListRow } from './page-parts'
import { optionRowLabel } from './player-options'
import { profilesPage } from './profiles-screen'
import { remotePage } from './remote-screen'
import { reportsPage } from './reports-screen'
import { askPage, sessionsPage, sessionPage } from './session-pages'
import { titlePage } from './title-screen'
import { socialPage, importPage, sitePage } from './tv-you-screens'
import { type App } from './use-app'
import { focusRoom, PageFrameContext } from './use-landing'
import { youPage, personalPage } from './you-screen'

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
 * outside React (the last shelf, her kept Sessões) is read on every draw. */
const views: Views = {
  start: (app, screen) => (
    <PageSkeleton
      shape={screen.shape}
      poster={screen.shape === 'grid' ? app.posters.cardWidth : app.cardWidth}
      tv={device.television}
    />
  ),
  login: loginPage,
  pair: pairPage,
  profiles: profilesPage,
  error: errorPage,
  shelf: shelfPage,
  menu: youPage,
  you: personalPage,
  friends: personalPage,
  connect: connectPage,
  remote: remotePage,
  social: socialPage,
  import: importPage,
  site: sitePage,
  device: devicePage,
  about: aboutPage,
  reports: reportsPage,
  accounts: accountsPage,
  administration: administrationPage,
  household: householdPage,
  sessions: sessionsPage,
  ask: askPage,
  session: sessionPage,
  downloads: downloadsPage,
  unlock: unlockPage,
  library: libraryPage,
}

/** The shelf screen's pages: the filters, a title, Explorar or Início. */
function shelfPage(app: App, screen: ShelfScreen, frame: PageFrame) {
  const { film, search } = screen
  if (editsFilters(search)) return filterPage(app, screen, search)
  if (film)
    return (
      <PageFrameContext value={frame}>
        {titlePage(app, screen, film, frame)}
      </PageFrameContext>
    )
  if (search) return explorePage(app, screen, search)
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
/** A page in its frame (#2755), drawn by the route that keeps it: it
 * scrolls on its own, as Início and the TV's Buscar scroll their rows. */
export function framed(app: App, screen: Screen, frame: PageFrame) {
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
            // The TV's rail has it, and Você is a row of it (#2931); the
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
