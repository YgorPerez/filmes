// The phone's tabs she has been to (#3416): their pages stay under the one
// she sees (`tabMove`, routes.ts), and what each one showed stays here, so
// that her next tap on it shows the page at once and reads it again behind.

import type { AccountPage } from './administration'
import type { Menu, ProfilesHome, ShelfScreen } from './app-screens.ts'
import type { ProfileSection } from './profile-sections'
import { inSettings } from './you-words.ts'

type Page = {
  kind: string
  viewers?: readonly { person: string }[]
  film?: unknown
  search?: { status?: string; films?: unknown; editing?: boolean }
}

const people = (page: Page) =>
  JSON.stringify(page.viewers?.map((viewer) => viewer.person))

/** Whose pages the kept ones are: another Casa, profile or Conta starts
 * over. */
export const pageOwner = (
  household: string,
  person: string,
  account: string | undefined,
) => JSON.stringify([household, person, account])

/** Explorar as she left it, for whoever `owner` says is there: another
 * profile, Casa or Conta starts over, and so does another group. */
export function exploreMemory<S extends Page>() {
  let last: { owner: string; screen: S } | undefined
  return {
    /** Hears each screen. One whose results are on their way, or did not
     * come, leaves nothing to go back to. */
    see(owner: string | undefined, screen: S) {
      if (last && last.owner !== owner) last = undefined
      const { search } = screen
      if (!owner || !search || screen.film || search.editing) return
      last = search.status || !search.films ? undefined : { owner, screen }
    },
    last: (owner: string | undefined, viewers: Page): S | undefined =>
      last?.owner === owner && last && people(last.screen) === people(viewers)
        ? last.screen
        : undefined,
  }
}

type KeptHome = {
  household: string
  profiles?: readonly { locked?: boolean; pin?: boolean }[]
}

/** Whether someone has a PIN, which reading the profiles again would close. */
const hasPin = (home: KeptHome) =>
  !!home.profiles?.some((p) => p.locked || p.pin)

/** What Você opens with: the last answer of the Casa's profiles, asked again
 * once it is older than `fresh` ms. Not where someone has a PIN: asking closes
 * every PIN on the device, the one that opened this profile and the one being
 * typed on the page too (#3686). */
export function homeMemory<H extends KeptHome>(
  fresh: number,
  now: () => number = Date.now,
) {
  let last: { home: H; at: number } | undefined
  const keep = (home: H) => {
    last = { home, at: now() }
  }
  return {
    keep,
    /** What has just changed in them, with no new reading. */
    change(update: (home: H) => H) {
      if (last) last = { ...last, home: update(last.home) }
    },
    /** Every answer of the server passes by here, on its way to the screen:
     * the profiles among them are the newest there are (#3671). */
    passed<S extends { kind: string }>(answer: S) {
      if (answer.kind === 'profiles') keep(answer as unknown as H)
      return answer
    },
    last: (household: string) =>
      last?.home.household === household
        ? {
            home: last.home,
            stale: now() - last.at >= fresh && !hasPin(last.home),
          }
        : undefined,
  }
}

type EditedHome = Pick<ProfilesHome, 'household' | 'profiles'>
/** Her page of Editar perfil or Reprodução; `keeper`'s has only the PIN. */
type ProfilePage = Exclude<AccountPage, { keeper: string }>

/** The Casa's profiles with hers as `page`, the server's last word on it. */
export const withProfile = <H extends EditedHome>(
  home: H,
  { person, name, avatar, playback }: ProfilePage,
): H => ({
  ...home,
  profiles: home.profiles.map((profile) => {
    if (profile.person !== person) return profile
    const { id: _, ...face } = profile.avatar ?? { initial: '' }
    return {
      ...profile,
      name,
      avatar: {
        ...face,
        initial: name.slice(0, 1).toUpperCase(),
        ...(avatar && { id: avatar }),
      },
      playbackProfile: playback,
    }
  }),
})

/** One visit to Editar perfil or Reprodução (#3686), and what the way back
 * shows of it. `changed` hears each page of hers. */
export function profileVisit(changed: (page: ProfilePage) => void) {
  let page: ProfilePage | undefined
  let first: ProfilePage | undefined
  let pin = false
  return {
    /** Before the answer: one that never comes may have changed it too. */
    sent(command: { action?: unknown }) {
      if (command.action === 'pin') pin = true
    },
    answered(next: AccountPage) {
      if ('keeper' in next) return
      first ??= next
      page = next
      changed(next)
    },
    namesChanged: () =>
      first?.titleNames?.main !== page?.titleNames?.main ||
      first?.titleNames?.second !== page?.titleNames?.second,
    /** The player takes its preferences from the shelf, even when the menu
     * reads the profiles again. Search can rebuild the group from its roster. */
    shelf(back: ShelfScreen): ShelfScreen {
      if (!page) return back
      const { person, playback } = page
      const update = (profile: ShelfScreen['chooser']) =>
        profile.person === person
          ? { ...profile, playbackProfile: playback }
          : profile
      return {
        ...back,
        chooser: update(back.chooser),
        viewers: back.viewers.map(update),
        profiles: back.profiles.map(update),
      }
    },
    /** The `home` she left, with what she changed. Undefined once she sent
     * another PIN for hers: the one she had typed opens nothing now. */
    home: <H extends EditedHome>(home: H): H | undefined => {
      if (pin) return undefined
      return page ? withProfile(home, page) : home
    },
  }
}
export type ProfileVisit = ReturnType<typeof profileVisit>

/** Whether a page that comes back shows what it showed: only where she came
 * from and her visit to it may differ. Opening a title from Explorar copies
 * its search, so the search is the same by what it holds (#4872). */
export function sameView(before: object, after: object) {
  return sameFields(
    before,
    after,
    (key, a, b) =>
      key === 'back' ||
      key === 'visit' ||
      (key === 'search' && !!a && !!b && sameFields(a, b)),
  )
}

/** Whether two objects hold the very same values, or those `alike` accepts. */
function sameFields(
  before: object,
  after: object,
  alike?: (key: string, a: unknown, b: unknown) => boolean,
) {
  const a = before as Record<string, unknown>
  const b = after as Record<string, unknown>
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].every(
    (key) => Object.is(a[key], b[key]) || alike?.(key, a[key], b[key]),
  )
}

/** Conta and Editar perfil open the same editor on TV. Both the immediate
 * return and a fresh read of the profiles must restore the original row. */
export function profileReturn(
  menu: Menu | undefined,
  section: ProfileSection = 'profile',
  visit?: ProfileVisit,
) {
  const focus = menu?.focus ?? section
  const label = inSettings(focus) ? 'Ajustes' : 'Você'
  const back = menu?.back && visit ? visit.shelf(menu.back) : menu?.back
  const kept = menu && visit?.home(menu.home)
  // Nobody has a PIN to lose: the profiles are to be read again.
  return { focus, label, back, kept, stale: !!kept && !hasPin(kept) }
}
