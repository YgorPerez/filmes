// Quem vai assistir?
import { signOut } from './app-buttons'
import { device, client } from './app-device'
import { type Screen } from './app-screens'
import { lastShelves } from './app-shelves'
import { showViewing } from './app-viewing'
import { targetViewing } from './handoff'
import { type PageFrame } from './page-frame'
import { ListRow } from './page-parts'
import { ProfilesView } from './profiles-view'
import { type App } from './use-app'

/** The profiles of the Casa. */
export function profilesPage(
  app: App,
  screen: Extract<Screen, { kind: 'profiles' }>,
  frame: PageFrame,
) {
  const {
    forgetTarget,
    interrupt,
    invitation,
    open,
    openViewers,
    pageRoom,
    report,
    setHousehold,
    setScreen,
    setSelected,
    target,
    verifiedPerson,
    watch,
  } = app
  return (
    <ProfilesView
      frame={frame}
      room={pageRoom(device.television ? 'wide' : 'compact')}
      unlock={client.unlock}
      television={device.television}
      origin={device.origin}
      profiles={screen.profiles}
      last={screen.last}
      pinProfile={'pinProfile' in screen ? screen.pinProfile : undefined}
      editing={device.editingForm}
      cancelTarget={target ? forgetTarget : undefined}
      choose={(viewers, chooser) => {
        const people = viewers.map((v) => v.person)
        const saved =
          !device.television &&
          !target &&
          lastShelves.recall(people, chooser.person)
        if (saved) {
          // Her last shelves at once, the new ones when they come.
          interrupt()
          setScreen({
            kind: 'shelf',
            household: screen.household,
            shelf: saved,
            viewers,
            chooser,
            profiles: screen.profiles,
          })
          void openViewers(screen, viewers, chooser).then(
            ({ shelf }) =>
              setScreen((current) =>
                current.kind === 'shelf' && current.viewers === viewers
                  ? { ...current, shelf }
                  : current,
              ),
            () => undefined,
          )
          return
        }
        void open(
          async (isCurrent) => {
            if (!target)
              return openViewers(
                screen,
                viewers,
                chooser,
                verifiedPerson === chooser.person,
              )
            void client
              .remember(
                screen.household,
                device.television ? viewers : [chooser],
                chooser,
              )
              .catch(() => undefined)
            setHousehold(screen.household)
            setSelected(undefined)
            const opened = await targetViewing(
              target,
              screen.household,
              viewers,
              client,
              chooser,
            )
            if (!isCurrent()) return screen
            showViewing(opened, forgetTarget, watch)
            return screen
          },
          { shelves: !target },
        )
      }}
      report={() => report()}
    >
      <ListRow title="Tenho um código de Sessão" onPress={invitation.enter} />
      {!!screen.id && (
        <ListRow
          title="Gerenciar perfis"
          onPress={() =>
            setScreen({
              kind: 'accounts',
              id: screen.id ?? '',
              profiles: screen.profiles,
            })
          }
        />
      )}
      {/* Only a phone signs in as a person (#2102); a TV stays the Casa's. */}
      {!device.television && !verifiedPerson && (
        <ListRow
          title="Sua Conta"
          onPress={() => setScreen({ kind: 'you', back: screen })}
        />
      )}
      {!screen.id && signOut(app, undefined, true)}
    </ProfilesView>
  )
}
