import {
  DEBRID_STATUS,
  DEEPL_STATUS,
  HOUSEHOLDS,
  OPEN_SUBTITLES,
  statusLine,
  type ServiceStatuses,
} from '@filmes/finder/administration'
import {
  DEVICE_WORDS,
  namedDevices,
  SERVICE_WORDS,
  TECHNICAL_SERVICES,
  type TechnicalService,
} from '@filmes/finder/household-page'
import type { HouseholdPage } from '#/platform/households'
import type { ApprovalRequest } from './approval-request'
import { shortDate } from './dates'

// What the views of a Casa's Ajustes técnicos say (#3204): which one
// `?ajustes=` asks for, and the line of each service and device.

export type { HouseholdPage }

const page = HOUSEHOLDS.page

export const isService = (view: string): view is TechnicalService =>
  (TECHNICAL_SERVICES as readonly string[]).includes(view)

/** What is saved of a service, in a line; null while it is off. */
export function savedLine(
  { debrid, deepl, openSubtitles }: HouseholdPage,
  service: TechnicalService,
) {
  if (service === 'debrid')
    return (
      debrid &&
      page.debridConfigured(
        page.debridServices[debrid.service],
        shortDate(debrid.configuredOn),
      )
    )
  if (service === 'deepl')
    return deepl && page.deeplConfigured(shortDate(deepl.configuredOn))
  return (
    openSubtitles &&
    OPEN_SUBTITLES.linked(
      openSubtitles.username,
      shortDate(openSubtitles.configuredOn),
    )
  )
}

/** How a service answers now, in a line; undefined before it does. */
export function liveLine(statuses: ServiceStatuses, service: TechnicalService) {
  const { debrid, deepl, opensubtitles } = statuses
  if (service === 'debrid') return debrid && statusLine(debrid, DEBRID_STATUS)
  if (service === 'deepl') return deepl && statusLine(deepl, DEEPL_STATUS)
  return opensubtitles && statusLine(opensubtitles, OPEN_SUBTITLES)
}

/** The Real-Debrid key waits for its check before it plays. */
export const isUnverified = (
  { debrid }: HouseholdPage,
  service: TechnicalService,
) =>
  service === 'debrid' && debrid?.service === 'real-debrid' && !debrid.torrentio

/** A service by its name: the debrid, by the one in use. */
export const serviceTitle = (
  { debrid }: HouseholdPage,
  service: TechnicalService,
) =>
  service === 'debrid' && debrid
    ? page.debridServices[debrid.service]
    : SERVICE_WORDS[service].title

export type Device = NonNullable<HouseholdPage['tvs']>[number]

/** "Último uso em 3 fev 2027". */
export const lastUse = ({ usedOn }: Device) =>
  usedOn ? DEVICE_WORDS.used(shortDate(usedOn)) : DEVICE_WORDS.unknown

/** The view of a device's page, in `?ajustes=`. */
export const DEVICE_VIEW = 'aparelho-'

/** The device a view of Ajustes técnicos is of; none for one disconnected
 * since. */
export const deviceOf = ({ tvs }: HouseholdPage, view: string) =>
  namedDevices(tvs ?? []).find(({ id }) => DEVICE_VIEW + id === view)

/** Whose approvals the page gives: a member without a Conta of a Dono's,
 * whose keeper confirms only the PIN. */
export const kept = (household: HouseholdPage, self: string) =>
  household.members.filter((member) => !member.owner && member.person !== self)

/** Why the approval a QR asked for has no form here (#3039). */
export function approvalProblem(
  household: HouseholdPage,
  self: string,
  { device, person }: ApprovalRequest,
) {
  if (!household.tvs) return undefined
  if (!household.tvs.some(({ id }) => id === device))
    return 'O aparelho deste QR não está nesta Casa. Peça outro QR no aparelho.'
  return person === undefined ||
    person === self ||
    kept(household, self).some((member) => member.person === person)
    ? undefined
    : `Este QR pede a Conta de @${person}. Entre com ela para autorizar.`
}
