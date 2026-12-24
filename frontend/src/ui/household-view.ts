import {
  DEBRID_STATUS,
  DEEPL_STATUS,
  HOUSEHOLDS,
  OPEN_SUBTITLES,
  statusLine,
  type ServiceStatuses,
} from '@filmes/finder/administration'
import {
  namedDevices,
  serviceTitle as namedService,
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

const names = page.debridServices

/** What is saved of a service, in a line; null while it is off. */
export function savedLine(
  { debrid, deepl, openSubtitles }: HouseholdPage,
  service: TechnicalService,
) {
  if (service === 'debrid') return debridLine(debrid)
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

export type DebridKey = HouseholdPage['debrid'][number]

/** "TorBox configurado em 12 nov 2026", of one of the Casa's keys. */
export const debridSaved = ({ service, configuredOn }: DebridKey) =>
  page.debridConfigured(names[service], shortDate(configuredOn))

function debridLine(keys: HouseholdPage['debrid']) {
  const [first] = keys
  if (!first) return null
  return keys.length === 1 ? debridSaved(first) : page.debridCount(keys.length)
}

/** The debrid services saved that the Finder does not play through yet, when
 * no other one plays. */
export function waitingLine({ debrid }: HouseholdPage) {
  if (debrid.length === 0 || debrid.some(({ plays }) => plays)) return undefined
  return page.debridWaiting(debrid.map(({ service }) => names[service]))
}

/** The debrid services that refuse the Casa's key now. */
export const refusedDebrid = ({ debrid = [] }: ServiceStatuses) =>
  debrid.flatMap(({ service, status }) =>
    status.state === 'refused' ? [service] : [],
  )

/** What a service that refuses what the Casa saved says; undefined while none
 * does. */
export function refusedLine(
  statuses: ServiceStatuses,
  service: TechnicalService,
) {
  if (service === 'debrid') {
    const refused = refusedDebrid(statuses).map((one) => names[one])
    return refused.length > 0 ? page.debridRefusedBy(refused) : undefined
  }
  return statuses[service]?.state === 'refused'
    ? liveLine(statuses, service)
    : undefined
}

/** How a service answers now, in a line; undefined before it does, and for
 * several debrid keys, which say it one by one on their page. */
export function liveLine(statuses: ServiceStatuses, service: TechnicalService) {
  const { debrid = [], deepl, opensubtitles } = statuses
  if (service === 'debrid') {
    const [first] = debrid
    return first && debrid.length === 1
      ? statusLine(first.status, DEBRID_STATUS)
      : undefined
  }
  if (service === 'deepl') return deepl && statusLine(deepl, DEEPL_STATUS)
  return opensubtitles && statusLine(opensubtitles, OPEN_SUBTITLES)
}

/** A service by its name: the debrid, by the ones the Casa has. */
export const serviceTitle = (
  { debrid }: HouseholdPage,
  service: TechnicalService,
) =>
  service === 'debrid' && debrid.length > 0
    ? HOUSEHOLDS.members(debrid.map((key) => names[key.service]))
    : namedService(service)

export type Device = NonNullable<HouseholdPage['tvs']>[number]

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
