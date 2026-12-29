// Another profile with the shell still drawn (#3672), from the menu of the
// face: what of the last person goes away, and how the next one opens. Apart
// from the hook, so that the tests run it over the app's own memories.
import { actionFailed } from './app-failure-report.ts'
import type {
  OpenOptions,
  ProfilesHome,
  Screen,
  ScreenLoader,
  ShelfScreen,
} from './app-screens.ts'
import type {
  finderClient,
  Profile,
  screenNavigation,
  ShelfData,
} from './client.ts'
import { isOnline } from './connection.ts'
import type { homePlace } from './home-place.ts'

type Client = Pick<
  ReturnType<typeof finderClient>,
  'leaveProfile' | 'closeOthers' | 'remember'
>

type App = {
  client: Client
  /** Which change is the last one: `begin` gives up the one before. */
  changes: Pick<ReturnType<typeof screenNavigation>, 'begin'>
  lastShelf: { keep(screen: undefined): void }
  place: Pick<ReturnType<typeof homePlace>, 'clear'>
  /** Gives up a play that waits for the Termos de reprodução. */
  dropPlay: () => void
  setSelected: (id: undefined) => void
  setPlayback: (playback: undefined) => void
  setSnapshot: (snapshot: undefined) => void
  setScreen: (next: Screen | ((current: Screen) => Screen)) => void
  open: (load: ScreenLoader, options: OpenOptions) => Promise<void>
  interrupt: () => unknown
  openViewers: (
    home: ProfilesHome,
    viewers: Profile[],
    chooser: Profile,
    how: { asOwn: boolean; live: boolean; wanted: () => boolean },
  ) => Promise<ShelfScreen>
  /** The shelves someone last saw in this run. */
  recall: (person: string) => ShelfData | undefined
  /** The way to "Quem vai assistir?": the profiles read again and kept. */
  readHome: () => Promise<Screen>
}

/** Opens a profile by `read`, and only then has the device `remember` it as
 * the last one: a refused one never opened, and the picker would mark it as
 * "Última vez" (#3671). `wanted`: whether she still waits for it. `shown`: her
 * last shelves are on the screen already, so it has opened. */
export async function openedAs<T>(
  read: () => Promise<T>,
  remember: () => Promise<void>,
  {
    wanted = () => true,
    shown = false,
  }: { wanted?: () => boolean; shown?: boolean } = {},
) {
  const keep = () => {
    // Not kept, the next picker marks who was there before.
    if (wanted()) void remember().catch(() => undefined)
  }
  if (shown) keep()
  const opened = await read()
  if (!shown) keep()
  return opened
}

/** Who watches in this shell, for the pages the TV keeps (#4877): the Casa,
 * the profile and whoever watches with them. */
export const whoWatches = (shell: ShelfScreen | undefined) =>
  shell &&
  JSON.stringify([
    shell.household,
    shell.chooser.person,
    ...shell.viewers.map((viewer) => viewer.person),
  ])

const isRefused = (error: unknown) =>
  error instanceof Object && 'code' in error && error.code === 'refused'

/** A change begins: nothing of whoever was in stays on the screen. The answer
 * says, at any moment, whether no other change came since. */
export function beginChange({
  client,
  changes,
  lastShelf,
  dropPlay,
  setSelected,
  setPlayback,
}: Pick<
  App,
  | 'client'
  | 'changes'
  | 'lastShelf'
  | 'dropPlay'
  | 'setSelected'
  | 'setPlayback'
>) {
  // A failed roster refresh or Back must not restore the previous viewer.
  lastShelf.keep(undefined)
  // The change goes on: the profile that opens takes the place of this one.
  void client
    .leaveProfile()
    .catch((error) => actionFailed('leave_profile', error, []))
  // It would open the player as whoever was in.
  dropPlay()
  setSelected(undefined)
  setPlayback(undefined)
  return changes.begin()
}

/** `home`: the profiles as the app has them, since reading them again locks
 * the one in use. They may be old, so a profile that is not there any more or
 * that the server refuses leads to "Quem vai assistir?", which reads them
 * again (#3671): with a connection, nothing of hers is drawn until the server
 * has taken the change. `pin`: the one she has just typed. `account`: whose Conta is
 * on this device. */
export function changeProfile(
  app: App,
  home: ProfilesHome,
  person: string,
  { pin, account }: { pin?: string; account?: string } = {},
) {
  const profile = home.profiles.find((p) => p.person === person)
  const toPicker = () => void app.open(app.readHome, { switching: true })
  if (!profile) {
    beginChange(app)
    return toPicker()
  }
  const chooser = { ...profile, locked: false }
  const viewers = [chooser]
  const isLast = beginChange(app)
  app.place.clear()
  app.setSnapshot(undefined)
  /** Her Início, or nothing when she was refused. */
  const load = async (wanted = () => true) => {
    const waits = () => isLast() && wanted()
    let closed = false
    try {
      await app.client.closeOthers(home.profiles, person, pin)
      closed = true
      // Given up on the way: the device would remember who she did not choose.
      if (!waits()) throw new Error('Another profile was chosen')
      return await app.openViewers(home, viewers, chooser, {
        asOwn: account === person,
        live: isOnline(),
        wanted: waits,
      })
    } catch (error) {
      // Of a change she gave up, no one waits for the answer.
      if (!waits()) throw error
      if (isOnline()) actionFailed('change_profile', error, [person])
      // The TV hears a refused PIN as it hears a lost connection.
      if (isRefused(error) || (!closed && isOnline())) return undefined
      throw error
    }
  }
  const openOrPick = async (_: () => boolean, wanted?: () => boolean) =>
    (await load(wanted)) ?? app.readHome()
  const next: ShelfScreen = {
    kind: 'shelf',
    household: home.household,
    ...(home.playback === false && { playback: home.playback }),
    shelf: { title: '', films: [] },
    viewers,
    chooser,
    profiles: home.profiles,
    pending: openOrPick,
  }
  // With a connection the server says first whether she is let in. Behind a
  // PIN her last shelves wait for it to be given again.
  const saved = pin || isOnline() ? undefined : app.recall(person)
  if (saved) {
    app.interrupt()
    app.setScreen({ ...next, shelf: saved, pending: undefined })
    void load().then(
      (opened) => {
        // Her last shelves go before the profiles are read again.
        if (!opened) return toPicker()
        const { shelf } = opened
        app.setScreen((current) =>
          current.kind === 'shelf' && current.viewers === viewers
            ? { ...current, shelf }
            : current,
        )
      },
      // As on the picker, the last ones stay, and so does she; `load` has told
      // why.
      () => {
        if (isLast())
          void app.client
            .remember(home.household, viewers, chooser)
            .catch(() => undefined)
      },
    )
    return
  }
  void app.open(
    async (isCurrent, wanted) => {
      if (isCurrent() && !isOnline())
        app.setScreen((current) =>
          current.kind === 'start' ? { ...current, shell: next } : current,
        )
      const opened = await openOrPick(isCurrent, wanted)
      // While it came, the TV's remote may have been left on a card of the
      // Início that was still under it (#3673).
      if (isCurrent()) app.place.clear()
      return opened
    },
    {
      shelves: true,
      tab: 'today',
      entering: true,
      late: true,
    },
  )
}
