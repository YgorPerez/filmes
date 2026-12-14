// The browser's side of "Avisos neste aparelho" (#582, map #457): whether
// this browser can take web push, its subscription, and the posts to
// `/avisos/inscricao`, which answer with her browsers as they are now.
// The service worker is the app's (`/sw.js`, #576). Browser only.

import { LINK_PUSH_PATH, PUSH_KEY_PATH, PUSH_PATH } from '#/content/operations'
import type { PushSettingsView } from '#/platform/push'
import type { SessionLinkView } from '#/platform/session-link'

/** Why turning push on did not go: she said no (`denied`), the server has
 * no VAPID key yet (`off`), or anything else (`failed`). */
export type PushFailure = 'denied' | 'off' | 'failed'

export class PushError extends Error {
  constructor(readonly reason: PushFailure) {
    super(reason)
  }
}

/** What this browser can do: push (`ok`), push once installed on the
 * home screen (`install`, an iPhone or iPad in Safari), or none. */
export type PushSupport = 'ok' | 'install' | 'unsupported'

const isApple = () =>
  /\b(iPhone|iPad|iPod)\b/u.test(navigator.userAgent) ||
  // iPadOS asks for the desktop site and says Macintosh, with touch.
  (/\bMacintosh\b/u.test(navigator.userAgent) && navigator.maxTouchPoints > 1)

const standalone = () =>
  window.matchMedia('(display-mode: standalone)').matches ||
  (navigator as { standalone?: boolean }).standalone === true

export function pushSupport(): PushSupport {
  const ok =
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  if (ok) return 'ok'
  return isApple() && !standalone() ? 'install' : 'unsupported'
}

/** The browser's permission for Avisos. */
export const pushPermission = (): NotificationPermission =>
  Notification.permission

const registration = () => navigator.serviceWorker.ready

/** This browser's endpoint, if it is subscribed. */
export async function currentEndpoint(): Promise<string | null> {
  const subscription = await (
    await registration()
  ).pushManager.getSubscription()
  return subscription?.endpoint ?? null
}

async function send(body: unknown): Promise<PushSettingsView> {
  const response = await fetch(PUSH_PATH, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!response.ok) throw new PushError('failed')
  return (await response.json()) as PushSettingsView
}

/** Whether the server can send Avisos: it has a VAPID key (#922). A
 * server that does not answer counts as one that cannot. */
export async function serverTakesPush(): Promise<boolean> {
  const response = await fetch(PUSH_KEY_PATH)
  return response.ok
}

/** The VAPID public key, as `pushManager.subscribe` takes it. */
async function serverKey(): Promise<Uint8Array<ArrayBuffer>> {
  const response = await fetch(PUSH_KEY_PATH)
  if (response.status === 404) throw new PushError('off')
  if (!response.ok) throw new PushError('failed')
  const { publicKey } = (await response.json()) as { publicKey: string }
  const base64 = publicKey.replaceAll('-', '+').replaceAll('_', '/')
  return Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))
}

/** Asks the permission and subscribes this browser; its endpoint and keys,
 * as the server stores them. */
async function subscribeHere() {
  if ((await Notification.requestPermission()) !== 'granted')
    throw new PushError('denied')
  const { pushManager } = await registration()
  const subscription =
    (await pushManager.getSubscription()) ??
    (await pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: await serverKey(),
    }))
  const { endpoint, keys } = subscription.toJSON()
  return { endpoint, keys }
}

/** Asks the permission, subscribes this browser and stores it for her. */
export async function turnOn(): Promise<PushSettingsView> {
  return send({ action: 'subscribe', subscription: await subscribeHere() })
}

/** The Session link and the Presente it chose (#583). */
export type PushLink = { sessao: string; chave: string; presente: string }

/** The link "Quer um lembrete" offers for, or null while it does not show:
 * only with Hoje é este out, which is what the reminder asks about, and
 * once her Votos are in (`sent`, the swipe's, or a Voto on some film) or
 * the Dono confirmed the film, which closes the Votos (#583, #967). */
export function reminderLink(
  view: SessionLinkView | null | undefined,
  chave: string | undefined,
  { sent = false }: { sent?: boolean } = {},
): PushLink | null {
  const presente = view?.selected?.person
  if (!view || !presente || !chave || !view.tonight) return null
  const due =
    sent || view.tonight.confirmed || view.films.some((f) => f.mine !== null)
  return due ? { sessao: view.session, chave, presente } : null
}

async function sendForLink(link: PushLink, body: object): Promise<boolean> {
  const response = await fetch(LINK_PUSH_PATH, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ...link, ...body }),
  })
  if (!response.ok) throw new PushError('failed')
  return ((await response.json()) as { subscribed: boolean }).subscribed
}

/** Whether this browser already takes Avisos for the link's Presente. */
export async function subscribedForLink(link: PushLink): Promise<boolean> {
  const endpoint = await currentEndpoint()
  return endpoint !== null && sendForLink(link, { action: 'status', endpoint })
}

/** Asks the permission, subscribes this browser and stores it for the
 * link's Presente. */
export async function turnOnForLink(link: PushLink): Promise<void> {
  await sendForLink(link, {
    action: 'subscribe',
    subscription: await subscribeHere(),
  })
}

/** Unsubscribes this browser and takes it out of her list. */
export async function turnOff(): Promise<PushSettingsView> {
  const subscription = await (
    await registration()
  ).pushManager.getSubscription()
  if (subscription === null) throw new PushError('failed')
  const view = await send({
    action: 'unsubscribe',
    endpoint: subscription.endpoint,
  })
  await subscription.unsubscribe()
  return view
}

/** Takes one of her browsers out of the list. */
export const removeDevice = (endpoint: string) =>
  send({ action: 'unsubscribe', endpoint })

/** The Aviso kinds one of her browsers takes; null, every kind. */
export const setKinds = (endpoint: string, kinds: string[] | null) =>
  send({ action: 'kinds', endpoint, kinds })

/** The kinds she ticked, or null when that is every kind there is (and
 * so also one a later map adds). */
export function nextKinds(
  all: ReadonlyArray<string>,
  current: ReadonlyArray<string> | null,
  kind: string,
  checked: boolean,
): string[] | null {
  const now = new Set(current ?? all)
  if (checked) now.add(kind)
  else now.delete(kind)
  const next = all.filter((k) => now.has(k))
  return next.length === all.length ? null : next
}
