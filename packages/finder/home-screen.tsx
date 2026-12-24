// Início: the shelves.
import { Text } from 'react-native'
import { label } from './access'
import { button } from './app-buttons'
import { client, device, network, receiver, homeSessions } from './app-device'
import { type ShelfScreen } from './app-screens'
import { sessionAccess, shelfFor } from './app-shelves'
import { removeContinue, shelfPlay } from './app-viewing'
import { Catalog } from './cinema'
import { FailureNotice } from './failure-notice'
import { HomeDownloads } from './home-downloads'
import { pageOpening } from './loading'
import { savedOn, pageKey } from './page-cache'
import { type PageFrame } from './page-frame'
import { PhoneInbox } from './phone-inbox'
import { seeReports } from './reports-screen'
import { type App } from './use-app'
import { ViewingChoices } from './viewing-choices'

/** Início, with her shelves or the group's. */
export function homePage(app: App, screen: ShelfScreen, frame: PageFrame) {
  const {
    clearShelves,
    downloads,
    homeResume,
    household,
    askFilm,
    library,
    marks,
    navigation,
    offline,
    open,
    place,
    setScreen,
    setSelected,
    setUnanswered,
    shelves,
    skip,
    skipped,
    unanswered,
    verifiedPerson,
  } = app
  const { shelf } = screen
  const menu = navigation(screen)
  const go = (id: string) =>
    menu.find((item) => 'id' in item && item.id === id)?.go
  const { primary, attendees, view } = shelfPlay(app, screen)
  const shelfKey = pageKey(
    'prateleiras',
    screen.viewers.length === 1
      ? { person: primary.person }
      : { person: screen.chooser.person, attendees },
  )
  const groupKey =
    screen.viewers.length > 1 ? pageKey('sessao', { attendees }) : undefined
  const kept = shelves.filter(
    (item) => item.key === shelfKey || item.key === groupKey,
  )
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
        saved={
          kept.length > 0 && (
            <>
              <Text className={label}>Salvo em {savedOn(kept[0].savedAt)}</Text>
              {kept.some((item) => item.changed) &&
                button('Atualizar Prateleiras', () => {
                  clearShelves()
                  void shelfFor(screen.viewers, screen.chooser).then(
                    (shelf) =>
                      setScreen((current) =>
                        current.kind === 'shelf' &&
                        current.viewers === screen.viewers
                          ? { ...current, shelf }
                          : current,
                      ),
                    () => undefined,
                  )
                })}
            </>
          )
        }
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
                offline={!!offline || unanswered}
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
        sessions={
          screen.viewers.length === 1
            ? homeSessions(
                screen.chooser.person,
                verifiedPerson === screen.chooser.person,
              )
            : undefined
        }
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
        explore={() => go('explore')?.()}
        toTell={go('sessions')}
      />
    </>
  )
}
