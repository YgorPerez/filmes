// The phone's tabs she has been to (#3416): their pages stay under the one
// she sees (`tabMove`, routes.ts), and what each one showed stays here, so
// that her next tap on it shows the page at once and reads it again behind.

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
            stale:
              now() - last.at >= fresh &&
              !last.home.profiles?.some((p) => p.locked || p.pin),
          }
        : undefined,
  }
}

/** Whether a page that comes back shows what it showed: only where she came
 * from and her visit to it may differ. */
export function sameView(before: object, after: object) {
  const a = before as Record<string, unknown>
  const b = after as Record<string, unknown>
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].every(
    (key) => key === 'back' || key === 'visit' || Object.is(a[key], b[key]),
  )
}
