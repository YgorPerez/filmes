// Início: the shelves.
import { memo } from 'react'
import { client, device, network, receiver, homeSessions } from './app-device'
import { type ShelfScreen } from './app-screens'
import { sessionAccess } from './app-shelves'
import { removeContinue, shelfPlay } from './app-viewing'
import { Catalog } from './cinema'
import { FailureNotice } from './failure-notice'
import { HomeDownloads } from './home-downloads'
import { pageOpening } from './loading'
import { type PageFrame } from './page-frame'
import { PhoneInbox } from './phone-inbox'
import { seeReports } from './reports-screen'
import { type App, type Pages } from './use-app'
import { ViewingChoices } from './viewing-choices'

type HomeProps = Pages['home'] & {
  screen: ShelfScreen
  frame: PageFrame
  /** No connection, or none for Início's own question (#2955). */
  offline: boolean
  sessions: ReturnType<typeof homeSessions> | undefined
}

/** Início, with her shelves or the group's. */
export function homePage(app: App, screen: ShelfScreen, frame: PageFrame) {
  const { person } = screen.chooser
  return (
    <HomePage
      {...app.pages.home}
      screen={screen}
      frame={frame}
      offline={!!app.offline || app.unanswered}
      // Read at each drawing of the app: the kept ones may be forgotten.
      sessions={
        screen.viewers.length === 1
          ? homeSessions(person, app.verifiedPerson === person)
          : undefined
      }
    />
  )
}

const HomePage = memo(function HomePage({
  screen,
  frame,
  offline,
  sessions,
  ...app
}: HomeProps) {
  const {
    downloads,
    goTo,
    homeResume,
    household,
    askFilm,
    library,
    marks,
    open,
    place,
    setScreen,
    setSelected,
    setUnanswered,
    skip,
    skipped,
  } = app
  const { shelf } = screen
  const { primary, attendees, view } = shelfPlay(app, screen)
  const openSession = (id: string) => {
    void open(
      async () => ({
        kind: 'session',
        id,
        access: await sessionAccess(screen),
        back: screen,
      }),
      pageOpening('session', 'list'),
    )
  }
  return (
    <>
      {!device.television && screen.viewers.length === 1 && (
        <PhoneInbox
          receiver={receiver}
          key={primary.person}
          household={household}
          person={primary.person}
          name={primary.name}
          open={() => library(primary.person, primary.name)}
          unanswered={setUnanswered}
        />
      )}
      <Catalog
        key={screen.chooser.person}
        frame={frame}
        // The TV's are in Você (#3425).
        notice={
          !device.television && (
            <>
              <FailureNotice
                person={screen.chooser.person}
                request={network}
                see={() => seeReports(app, screen)}
              />
              <HomeDownloads
                person={screen.chooser.person}
                offline={offline}
                library={client.library}
                open={downloads}
              />
              {screen.viewers.length === 1 && (
                <ViewingChoices
                  key={primary.person}
                  person={primary.person}
                  request={network}
                />
              )}
            </>
          )
        }
        sessions={sessions}
        chooser={screen.chooser.name}
        attendees={screen.viewers.map((v) => v.name)}
        openSession={openSession}
        ask={() => askFilm(screen)}
        repeatSession={async (id) =>
          openSession(await (await sessionAccess(screen)).again(id))
        }
        dismissInvitation={
          shelf.home?.invite && !skipped.includes(screen.chooser.person)
            ? () => skip((current) => [...current, screen.chooser.person])
            : undefined
        }
        place={place}
        resume={(item) => {
          homeResume.mark(item.id)
          view(
            item.id,
            shelf.unfinished?.find((f) => f.id === item.id)?.episode,
            attendees,
            item,
          )
        }}
        shelf={shelf}
        tv={device.television}
        marks={marks}
        remove={(item) => removeContinue(app, screen, item.id)}
        select={(item) => {
          setSelected(item.id)
          setScreen({ ...screen, film: item })
        }}
        explore={() => goTo(screen, 'explore')}
        toTell={() => goTo(screen, 'sessions')}
      />
    </>
  )
})
