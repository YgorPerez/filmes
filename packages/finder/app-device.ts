// The app on this device: the native module, the clients that read the
// server through it and the pages kept on it.
import * as Updates from 'expo-updates'
import { Linking } from 'react-native'
import { bundleName, watchErrors } from './app-errors'
import version from './app-version.json'
import { timedReads } from './app-openings'
import { joined, limited } from './app-reads'
import { askedAhead } from './asked-ahead'
import { downloadReceiver, finderClient } from './client'
import { receiveConnection } from './connection'
import { FinderDevice } from './device'
import { reportFailure } from './failure-report'
import { finderQrUrl } from './finder-qr'
import { DRAFTS_KEY, inviteDrafts } from './invite-drafts'
import { pendingLinks } from './handoff'
import { keptSessions } from './kept-sessions'
import { labSignIn } from './lab-sign-in'
import { launchMemory } from './launch-shell'
import { devicePageStore, authorizedPages } from './page-cache'
import { openedProfile, personalClient, type PersonalClient } from './personal'
import { AT_TMDB } from './release-list'
import { type SitePath } from './site-pages'
import { toast } from './toast'
import { goesOut } from './update-restart'

export const device: {
  origin: string
  practiced: boolean
  finishPractice(): void
  television: boolean
  /** Whether there is a network now (#3170). */
  online(): boolean
  /** Whether an update may leave this page (#2945). */
  updateScreen(safe: boolean): void
  editingForm: (active: boolean) => void
  /** Keeps the screen on while the pairing code shows (#4635); the player
   * keeps its own. */
  keepAwake: (on: boolean) => void
  labWatch(): number
  view(body: string): void
  /** Looks for the sources [body] would play, ahead of the tap (#2803), on mobile data
   * the list alone (#3244); null when its page was left. */
  prepare(body: string | null): void
  control(action: string, body: string): void
  /** The remote of the whole TV (#3145): `whole-tv.ts` says what to ask. */
  wholeTv(action: string, body: string): void
  /** The phone's scanner (#3038): the answer `scanOutcome` reads. */
  scanQr(): Promise<string>
  call(action: string, body: string | null): Promise<string>
  /** Writes what is about to close the app (#2935). */
  crashed: (failure: string) => void
} = FinderDevice

receiveConnection(() => device.online())

const globals = globalThis as {
  ErrorUtils?: Parameters<typeof watchErrors>[0]['errors']
  HermesInternal?: Parameters<typeof watchErrors>[0]['hermes']
}
/** The JavaScript running, by the name its source map has. */
export const bundle = bundleName(
  version.code,
  Updates.isEmbeddedLaunch ? null : Updates.updateId,
)
/** Hears the errors of every screen (#2935), and where she is as one comes. */
export const lookAt = watchErrors({
  errors: globals.ErrorUtils,
  hermes: globals.HermesInternal,
  bundle,
  call: (action, body) => device.call(action, body),
  crashed: device.crashed,
})

let practiced = device.practiced
/** Whether this device has done the Sessão's practice. */
export const hasPracticed = () => practiced
export function finishPractice() {
  practiced = true
  device.finishPractice()
}

const call = (action: string, body: string | null) => device.call(action, body)
export const network = timedReads(
  process.env.EXPO_PUBLIC_FINDER_LAB ? labSignIn(call) : call,
)

/** A page of the site the app has none for, in the browser. */
export function openWeb(path: string) {
  goesOut()
  device
    .call('navegador', JSON.stringify({ path }))
    .catch(() => toast('Não foi possível abrir o navegador.'))
}

/** TMDB's page of a title out of the Catálogo (#4086). The TV has no browser. */
export function openAtTmdb(url: string) {
  if (device.television) return toast(AT_TMDB.none)
  openSource(url)
}

export function openSource(url: string) {
  goesOut()
  Linking.openURL(url).catch((error: unknown) => {
    reportFailure({ operation: 'action', error })
    toast('Não foi possível abrir o navegador.')
  })
}

/** A page of the site in Chrome, by its name, which only it can cast from
 * (#4030); false when this phone has no Chrome to open. */
export async function openChrome(path: string) {
  goesOut()
  try {
    await device.call('navegador', JSON.stringify({ path, chrome: true }))
    return true
  } catch {
    // The native side refuses it for this alone, and the player keeps the
    // reason in its trace (`no_chrome`).
    return false
  }
}

/** The native player, with the play's JSON. */
export function openPlayer(body: string) {
  goesOut()
  device.view(body)
}

/** The Termos stopped a playback start (#4327), as the player would tell it. */
export function startRefused(start: string) {
  device.call('inicio-recusado', start).catch((error: unknown) => {
    // Only a measure is lost: she is answering the Termos.
    console.warn('start_refused', error instanceof Error ? error.name : 'error')
  })
}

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
const sessionsKept = keptSessions(
  devicePageStore((action, body) => device.call(action, body)),
)
/** What she has seen stays on the device across launches (#2152). */
export const pages = authorizedPages(joined(network), sessionsKept.store)
/** Whether this launch opens in her shell (`launch-shell.ts`). */
export const lastLaunch = launchMemory(sessionsKept.store)
/** The answers of an invite's voting she has not sent (#5006). */
export const drafts = inviteDrafts({
  read: () => network('catalogo-local', { key: DRAFTS_KEY }),
  write: (memory) => network('catalogo-local', { key: DRAFTS_KEY, memory }),
  failed: (error) => reportFailure({ operation: 'action', error }),
})
export const request = limited(drafts.leaving(pages.request))
export const client = finderClient(request)
const start = () => client.startPhone()
/** Where the TV's launch starts: asked as the app loads, while the first
 * drawing goes on, and not after it (#4874). */
export const launchTv = device.television ? askedAhead(start) : start

export const receiver = downloadReceiver(network)
export const liveClient = finderClient(
  limited((action, body, wait) => pages.request(action, body, wait, true)),
)
const editQueues = new Map()
export const account = personalClient(request, device.origin, editQueues)
const opened = new Map<string, PersonalClient>()
/** What is hers, for the profile of `person` on the phone: by her own Conta when
 * this phone is signed in as her (`verified`), and by the Casa for anyone else's
 * (#3680). */
export function accountOf(person: string, verified: string | undefined) {
  if (person === verified) return account
  const client =
    opened.get(person) ??
    personalClient(openedProfile(request, person), device.origin, editQueues)
  opened.set(person, client)
  return client
}
// Identity must come from the live grant, never a kept profile page.
export const liveAccount = personalClient(limited(network))
/** Início's Sessões (`kept-sessions.ts`): as her own Conta, or the Casa's for
 * the profile chosen here. */
export const homeSessions = sessionsKept.reading({
  own: liveAccount.homeSessions,
  casa: (person) => client.homeSessions(person),
})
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
