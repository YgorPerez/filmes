// The app on this device: the native module, the clients that read the
// server through it and the pages kept on it.
import { downloadReceiver, finderClient } from './client'
import { FinderDevice } from './device'
import { finderQrUrl } from './finder-qr'
import { pendingLinks } from './handoff'
import { keptAnswer } from './loading'
import { devicePageStore, authorizedPages } from './page-cache'
import { personalClient } from './personal'
import { type SitePath } from './site-pages'

export const device: {
  origin: string
  practiced: boolean
  finishPractice(): void
  television: boolean
  /** Whether an update may leave this page (#2945). */
  updateScreen(safe: boolean): void
  editingForm: (active: boolean) => void
  view(body: string): void
  /** Looks for the sources [body] would play, ahead of the tap (#2803); null when its page was left. */
  prepare(body: string | null): void
  control(action: string, body: string): void
  /** The phone's scanner (#3038): the answer `scanOutcome` reads. */
  scanQr(): Promise<string>
  call(action: string, body: string | null): Promise<string>
} = FinderDevice

let practiced = device.practiced
/** Whether this device has done the Sessão's practice. */
export const hasPracticed = () => practiced
export function finishPractice() {
  practiced = true
  device.finishPractice()
}

export async function network(action: string, body?: Record<string, unknown>) {
  return JSON.parse(
    await device.call(action, body ? JSON.stringify(body) : null),
  )
}

/** The native player, with the play's JSON. */
export const openPlayer = (body: string) => device.view(body)
/** A Continuar no app she has not opened yet, kept on the phone (#2577). */
export const pendingLink = pendingLinks({
  read: async () => {
    const held = JSON.parse(await device.call('continuacao', null)) as unknown
    return typeof held === 'string' ? held : null
  },
  write: async (held) =>
    void (await device.call(
      'continuacao',
      JSON.stringify({ held: held ?? '' }),
    )),
})
/** What she has seen stays on the device across launches (#2152). */
export const pages = authorizedPages(
  network,
  devicePageStore((action, body) => device.call(action, body)),
)
export const request = pages.request
export const client = finderClient(request)

export const receiver = downloadReceiver(network)
export const liveClient = finderClient((action, body) =>
  pages.request(action, body, true),
)
export const account = personalClient(request, device.origin)
// Identity must come from the live grant, never a kept profile page.
export const liveAccount = personalClient(network)
/** Início's Sessões, tonight's and the last one (#2944), kept so that the
 * page does not move when the new answer comes (#2711): as her own Conta, or
 * the Casa's for the profile chosen here. */
const ownSessions = keptAnswer(liveAccount.homeSessions)
const casaSessions = keptAnswer((person) => client.homeSessions(person))
export const homeSessions = (person: string, own: boolean) =>
  (own ? ownSessions : casaSessions)(person)
/** The TV's QR of a page of the site (#2173), drawn natively. */
export const siteQr = async (path: SitePath) =>
  (await network('site-qr', { path })) as { url: string; qr: string }
/** The QR of the site's page where someone approves this device's
 * administration (#3039); none, and the code alone does. */
export async function approvalQr(approval: {
  household: string
  device: string
  code: string
  person?: string
}) {
  try {
    const url = finderQrUrl({ kind: 'admin', ...approval }, device.origin)
    const { qr } = (await network('qr', { url })) as { qr: string }
    return { url, qr }
  } catch {
    return undefined
  }
}

export const home = device.television ? client.home : client.onlinePhone
