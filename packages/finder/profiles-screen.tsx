// Quem vai assistir?
import { memo } from 'react'
import { signOut } from './app-buttons'
import { device, client } from './app-device'
import { type Screen } from './app-screens'
import { lastShelves } from './app-shelves'
import { showViewing } from './app-viewing'
import { openedOnce, targetViewing } from './handoff'
import { type PageFrame } from './page-frame'
import { ListRow } from './page-parts'
import { ProfilesView } from './profiles-view'
import { type Pages } from './use-app'
import { pageRoom } from './viewport'

/** The profiles of the Casa. */
export const ProfilesPage = memo(function ProfilesPage({
  enterSession,
  forgetTarget,
  frame,
  interrupt,
  lastShelf,
  open,
  openViewers,
  report,
  screen,
  setHousehold,
  setPlayback,
  setScreen,
  setSelected,
  target,
  verifiedPerson,
  watch,
  width,
}: Pages['profiles'] & {
  screen: Extract<Screen, { kind: 'profiles' }>
  frame: PageFrame
}) {
  return (
    <ProfilesView
      frame={frame}
      room={pageRoom(
        width,
        device.television,
        device.television ? 'wide' : 'compact',
      )}
      unlock={client.unlock}
      television={device.television}
      origin={device.origin}
      profiles={screen.profiles}
      last={screen.last}
      group={'group' in screen && screen.group}
      editing={device.editingForm}
      cancelTarget={target ? forgetTarget : undefined}
      titleBehind={device.television ? client.titleBehind : undefined}
      prepare={(viewers) => {
        // What she came to play opens no Início.
        if (target) return
        // Nobody waits for it: when it fails, Início asks for its own list and
        // says why, and the server's log has this one's reason.
        void client.prepareGroup(viewers).catch(() => undefined)
      }}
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
          void openViewers(screen, viewers, chooser, { shown: true }).then(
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
        const follow =
          target &&
          openedOnce(
            () =>
              targetViewing(target, screen.household, viewers, client, chooser),
            (opened) => showViewing(opened, forgetTarget, watch),
          )
        void open(
          async (isCurrent, wanted) => {
            if (!follow)
              return openViewers(screen, viewers, chooser, {
                asOwn: verifiedPerson === chooser.person,
                wanted,
              })
            void client
              .remember(
                screen.household,
                device.television ? viewers : [chooser],
                chooser,
              )
              .catch(() => undefined)
            setHousehold(screen.household)
            setSelected(undefined)
            const opened = await follow(isCurrent)
            if (!isCurrent()) return screen
            // The TVs answer only whoever is in, and the remote opens over
            // her pages (#4937).
            if (opened.viewing && opened.tv)
              return openViewers(screen, viewers, chooser, {
                asOwn: verifiedPerson === chooser.person,
              })
            return screen
          },
          { shelves: !target, ...(!target && { late: true }) },
        )
      }}
      report={() => report()}
    >
      <ListRow title="Tenho um código de Sessão" onPress={enterSession} />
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
      {!screen.id && signOut({ open, lastShelf, setPlayback }, undefined, true)}
    </ProfilesView>
  )
})
