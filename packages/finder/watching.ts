// Who is watching, and what a tap on a face does (#3672): the same on the
// TV's menu and on the phone's Você (#3686).
import { client, device } from './app-device'
import type { Menu, ProfilesHome, ShelfScreen } from './app-screens'
import type { ProfileMenuSource } from './profile-menu-view'

/** Who is watching, whoever chooses first. */
export const watching = ({ viewers, chooser }: ShelfScreen) => [
  chooser,
  ...viewers.filter((p) => p.person !== chooser.person),
]

/** `home`: the profiles as the app has them. Reading them again would lock
 * every one with a PIN, the one in use too. */
export function menuSource(
  shell: ShelfScreen,
  home: () => ProfilesHome,
  app: {
    changeTo: (shell: ShelfScreen, person: string, pin?: string) => void
    openHousehold: (menu: Menu) => void
    switchProfile: () => void
    watchTogether: () => void
  },
): ProfileMenuSource {
  return {
    profiles: () => home().profiles,
    viewers: watching(shell),
    casa: true,
    unlock: client.unlock,
    editing: device.editingForm,
    everyone: app.switchProfile,
    change: (person, pin) => app.changeTo(shell, person, pin),
    rows: {
      group: app.watchTogether,
      ...(home().id && {
        add: () =>
          app.openHousehold({
            kind: 'menu',
            home: home(),
            back: shell,
            focus: 'household',
          }),
      }),
    },
  }
}
