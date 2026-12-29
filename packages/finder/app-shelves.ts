// Her shelves: read, remembered for the next time, and whose Sessões they
// open.
import {
  device,
  client,
  account,
  homeSessions,
  liveAccount,
  liveClient,
  pages,
} from './app-device'
import { type ShelfScreen } from './app-screens'
import { type Profile, type ShelfData } from './client'
import { sessionsReady } from './kept-sessions'
import { shelfMemory } from './loading'
import { newerShelves } from './newer-shelves'
import {
  personalSessions,
  viewerSessions,
  type SessionAccess,
} from './session-access'

/** Use the signed-in phone account or the selected Casa profile. */
export async function sessionAccess(
  shelf: ShelfScreen,
): Promise<SessionAccess> {
  return viewerSessions(
    account,
    client,
    shelf.chooser.person,
    device.television ? undefined : liveAccount,
  )
}

/** Her Sessões as her own Conta, the same each time she comes to them. */
export const ownSessions = personalSessions(account, client)

/** Whether this phone's Conta is no longer `person`'s. An answer that did not
 * come says nothing. */
export const signedOut = (person: string) =>
  liveAccount.profile().then(
    ({ profile }) => profile.handle !== person,
    (error: unknown) =>
      error instanceof Object && 'code' in error && error.code === 'pair',
  )

/** The shelves she last saw with these people, kept for this run (#2148). */
export const lastShelves = shelfMemory<ShelfData>()

/** The TV's newer shelves, until the next time she comes to Início (#3422). */
export const newerHome = newerShelves({
  kept: client,
  live: liveClient,
  behind: pages.behind,
  locked: pages.locked,
})

/** Her shelves, or the group's, remembered for the next time she picks them.
 * `asOwn` says that Início opens now, and whether as her own Conta;
 * `live`, that only the server's answer will do, and no copy kept here. */
export async function shelfFor(
  viewers: Profile[],
  chooser: Profile,
  { asOwn, live }: { asOwn?: boolean; live?: boolean } = {},
) {
  newerHome.pick()
  const [shelf] = await Promise.all([
    newerHome.read(viewers, chooser, live),
    sessionsReady(
      homeSessions,
      chooser.person,
      // A group's Sessão comes with its shelves.
      viewers.length > 1 ? undefined : device.television ? false : asOwn,
    ),
  ])
  if (!device.television)
    lastShelves.remember(
      viewers.map((v) => v.person),
      chooser.person,
      shelf,
    )
  return shelf
}

/** The last shelf screen, kept outside render. */
export function lastShelfMemory() {
  let last: ShelfScreen | undefined
  return {
    keep(screen: ShelfScreen | undefined) {
      last = screen
    },
    last: () => last,
  }
}
