// Her shelves: read, remembered for the next time, and whose Sessões they
// open.
import {
  device,
  client,
  account,
  homeSessions,
  liveAccount,
} from './app-device'
import { type ShelfScreen } from './app-screens'
import { type Profile, type ShelfData } from './client'
import { shelfMemory } from './loading'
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

/** Her shelves, or the group's, remembered for the next time she picks them. */
export async function shelfFor(viewers: Profile[], chooser: Profile) {
  const people = viewers.map((v) => v.person)
  // Her last Sessões come with the shelves: Início's first drawing has both.
  const [read] = await Promise.all([
    viewers.length === 1
      ? client.shelf(people[0])
      : groupHome(people, chooser.person),
    ...[true, false].map((own) => homeSessions(chooser.person, own).recall()),
  ])
  const shelf = read ?? { title: 'Sem títulos nas Prateleiras', films: [] }
  if (!device.television) lastShelves.remember(people, chooser.person, shelf)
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

/** A group's home (#1953): its recommendation is Para você, and the other
 * rows and the progress are the chooser's, within the youngest child's
 * limit (#1957). */
async function groupHome(attendees: string[], chooser: string) {
  const [group, own] = await Promise.all([
    client.group(attendees, { chooser }),
    client.shelf(chooser, attendees).catch(() => null),
  ])
  if (!own) return { ...group, home: { shelves: [], group: group.films } }
  return {
    ...own,
    title: group.title,
    films: group.films,
    ...(group.session && { session: group.session }),
    home: { shelves: own.home?.shelves ?? [], group: group.films },
  }
}
