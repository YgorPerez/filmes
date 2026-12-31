// The phone's shell at a cold launch (#3416): whose Início is on its way is
// known only some hundred milliseconds in, and the tab bar that came then
// changed the page under it. The device keeps that the last launch
// opened in her shell, and the next one draws it from its first frame.
import { AVATARS } from './avatars.ts'
import type { Profile } from './client.ts'
import { screenTab } from './loading.ts'
import { HERS, type PageStore } from './page-cache.ts'

/** Whose Sessões Início shows, and whether as her own Conta. */
export type SessionsViewer = { person: string; asOwn: boolean }

/** What the last launch says of this one: her face, for Você's tab, and
 * whose Início it was. */
export type LaunchShell = {
  face?: Pick<Profile, 'name' | 'avatar'>
  viewer?: SessionsViewer
}

/** What the launch after `chooser` came in expects: null when it opens on
 * "Quem vai assistir?", for her PIN. `account`: whose Conta is on this phone. */
export function nextLaunch(
  { person, name, avatar }: Pick<Profile, 'person' | 'name' | 'avatar'>,
  profiles: readonly Pick<Profile, 'person' | 'locked' | 'pin'>[],
  account: string | undefined,
): LaunchShell | null {
  if (profiles.some((p) => p.person === person && (p.locked || p.pin)))
    return null
  return {
    face: { name, avatar },
    viewer: { person, asOwn: account === person },
  }
}

/** What an app of before #3672 kept: only the address of her Avatar's PNG. */
type OldShell = { image?: string; viewer?: SessionsViewer }

/** The shell as this app reads it. The old one has no name, which only a
 * screen reader hears, and not while the launch goes on. */
function shellOf({ image, ...shell }: LaunchShell & OldShell): LaunchShell {
  const avatar = AVATARS.find(({ id }) => image?.endsWith(`/${id}.png`))
  if (!avatar) return shell
  return {
    ...shell,
    face: { name: '', avatar: { id: avatar.id, initial: '' } },
  }
}

/** Gone with what is kept of her Conta or of the Casa. */
const KEY = `${HERS}${JSON.stringify({ path: 'casca' })}`

export function launchMemory(
  store: PageStore,
  now: () => Date = () => new Date(),
) {
  // Asked as the app starts, so that the first drawing finds it.
  const read = store.read(KEY).then(
    (saved) => (saved?.page ? shellOf(saved.page) : null),
    // Not read, the launch opens without it.
    () => null,
  )
  let known: LaunchShell | null | undefined
  const ready = read.then((shell) => {
    known = shell
    return shell
  })
  return {
    ready,
    /** Undefined while the device has not said. */
    known: () => known,
    /** How this launch opened: in her shell, or on the login or the picker. */
    keep(shell: LaunchShell | null) {
      const kept = shell
        ? store.write(KEY, { page: shell, savedAt: now().toISOString() })
        : store.clear(KEY)
      // Not kept, the next launch opens without it.
      void kept.catch(() => undefined)
    },
  }
}

type Screen = Parameters<typeof screenTab>[0]

/** Her shell around the phone's page: `live` once it is known whose it is,
 * and `still`, drawn in its place, while a launch only expects it or another
 * profile is on its way in. A tap at a launch waits for `live` (#5054), and on
 * the way to another profile it does nothing. */
export function phoneShell({
  screen,
  shell,
  tab,
  launching,
}: {
  screen: Screen
  shell: boolean
  tab: boolean
  /** What the last launch says, while this one has shown no page. */
  launching: LaunchShell | null | undefined
}): 'live' | 'still' | undefined {
  if (shell && tab) return 'live'
  if (shell || screen.kind !== 'start' || screen.switching) return undefined
  return launching || screen.entering ? 'still' : undefined
}
