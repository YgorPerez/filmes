import { addDays, shareHousehold, type Engine } from '@filmes/engine'
import {
  HOUSEHOLD_LINK_PATH,
  type HouseholdLinkShown,
} from '@filmes/finder/household-page'
import { shortDate } from '#/ui/dates'

// The Link da Casa on a device (#3206, spec #3166, D31). A TV has no Conta,
// so it shows the link on the strictest proof there is of who holds it: her
// own profile, open on that TV with its PIN, and her approval of it confirmed
// on the site with her own Conta, minutes ago. The Casa's code and a phone's
// approval of itself are not enough. The password never leaves here.

/** The last day a link that stops on `expiresOn` works. */
export const lastLinkDay = (expiresOn: string) =>
  shortDate(addDays(expiresOn, -1))

/** The link as a device shows it: it adds its own site and draws the QR. */
export const linkShown = ({
  token,
  expiresOn,
}: {
  token: string
  expiresOn: string
}): HouseholdLinkShown => ({
  path: `${HOUSEHOLD_LINK_PATH}#${token}`,
  until: lastLinkDay(expiresOn),
})

/** Her own profile on this TV, which this approval is of and by herself.
 * It may be closed: the proof of its PIN lasts hours. */
export function herProfileOnTv(
  entry: { personal?: string },
  approver: string,
  person: unknown,
  {
    target,
    profiles,
  }: {
    target?: boolean
    profiles: readonly { person: string; locked?: boolean }[]
  },
) {
  return target === true && entry.personal === approver && person === approver
    ? profiles.find((p) => p.person === approver)
    : undefined
}

/** Whether that profile is open here too. */
function onHerTv(...asked: Parameters<typeof herProfileOnTv>) {
  const profile = herProfileOnTv(...asked)
  return profile !== undefined && !profile.locked
}

/** Whether this approval may show the link on this device. */
export const mayShowLink = (
  entry: { personal?: string; fresh?: () => boolean },
  ...device: Parameters<typeof onHerTv> extends [unknown, ...infer Rest]
    ? Rest
    : never
) => entry.fresh?.() === true && onHerTv(entry, ...device)

/** The link, while `holds` stays true from before it is read until it
 * leaves; null when it does not, and `'refused'` for a Casa with no password. */
export async function approvedLink(
  engine: Engine,
  household: string,
  owner: string,
  holds: () => Promise<boolean>,
) {
  if (!(await holds())) return null
  const link = await engine.run(shareHousehold({ household }), { owner })
  if (!(await holds())) return null
  return link.exitCode === 0 ? linkShown(link.output) : 'refused'
}
