// Her shelves: read, remembered for the next time, and whose Sessões they
// open.
import {
  device,
  client,
  account,
  homeSessions,
  liveAccount,
  liveClient,
} from './app-device'
import { type ShelfScreen } from './app-screens'
import { type Profile, type ShelfData } from './client'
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
export const newerHome = newerShelves({ kept: client, live: liveClient })

/** How long the TV's Início waits for the Sessões when it has none of today. */
const SESSIONS_WAIT_MS = 1500

/** Her Sessões, there for Início's first drawing. The TV takes in none that
 * comes later (`Catalog`), so with none kept of today it waits a little for
 * the server; a group's Sessão comes with its shelves. */
const sessionsFor = (viewers: Profile[], { person }: Profile) =>
  device.television && viewers.length === 1
    ? homeSessions(person, false).ready(SESSIONS_WAIT_MS)
    : Promise.all(
        [true, false].map((own) => homeSessions(person, own).recall()),
      )

/** Her shelves, or the group's, remembered for the next time she picks them. */
export async function shelfFor(viewers: Profile[], chooser: Profile) {
  newerHome.pick()
  const [shelf] = await Promise.all([
    newerHome.read(viewers, chooser),
    sessionsFor(viewers, chooser),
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
