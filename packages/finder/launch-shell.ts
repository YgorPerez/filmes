// The phone's shell at a cold launch (#3416): whose Início is on its way is
// known only some hundred milliseconds in, and the header and the tab bar that
// came then pushed the skeleton down. The device keeps that the last launch
// opened in her shell, and the next one draws it from its first frame.
import { AVATARS } from './avatars.ts'
import type { Profile } from './client.ts'
import { screenTab } from './loading.ts'
import { HERS, type PageStore } from './page-cache.ts'

/** Whose Sessões Início shows, and whether as her own Conta. */
export type SessionsViewer = { person: string; asOwn: boolean }

/** What the last launch says of this one: her face, for the header and Você's
 * tab, and whose Início it was. */
export type LaunchShell = {
  face?: Pick<Profile, 'name' | 'avatar'>
  viewer?: SessionsViewer
}

/** What the launch after `chooser` came in expects: null when it opens on
 * "Quem vai assistir?", for her PIN, and undefined when it opens on someone
 * else, the one whose Conta (`account`) is on this phone. */
export function nextLaunch(
  { person, name, avatar }: Pick<Profile, 'person' | 'name' | 'avatar'>,
  profiles: readonly Pick<Profile, 'person' | 'locked'>[],
  account: string | undefined,
): LaunchShell | null | undefined {
  if (account && account !== person) return undefined
  if (profiles.some((p) => p.person === person && p.locked)) return null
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

/** Whether the tabs that only take their place have Amigos, as the ones that
 * come will: only whose Conta is on this phone has it (#3671). */
export function friendsExpected({
  screen,
  launching,
  online,
}: {
  screen: Screen
  launching: LaunchShell | null | undefined
  /** With no connection a launch does not hear whose Conta it is. */
  online: boolean
}) {
  if (screen.entering) return !!screen.own
  // What an app of before #3416 kept may not say whose Início it was.
  return online && launching?.viewer?.asOwn !== false
}

/** Her shell around the phone's page: `live` once it is known whose it is,
 * and `still`, drawn in its place and answering no tap, while a launch only
 * expects it or another profile is on its way in. */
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
