import {
  queryOptions,
  QueryClient,
  QueryClientContext,
  useQuery,
} from '@tanstack/react-query'
import { readRestorePreview, readPushSettings } from '#/content/import-actions'
import { LINK_PUSH_PATH, PUSH_KEY_PATH, PUSH_PATH } from '#/content/operations'
import { readMyModeration, readProfileSwitch } from '#/content/profile-reads'
import { readConnections } from '#/content/connections'
import { readFailureReportChoice } from '#/content/failure-reports'
import {
  readMyStart,
  readPersonPage,
  readQueue,
  readMyPrograms,
} from '#/content/people'
import { type MyTastePart, GRID_PAGE } from '#/content/paths'
import { readSessionNote, readSurprise } from '#/content/sessions'
import { useRouterState } from '@tanstack/react-router'
import { ownerSagaAction, type SagaReaders } from '#/content/gallery-search'
import { readOwnerSagaCards, readOwnerSagaFilms } from '#/content/gallery'
import { readShelfPage } from '#/content/home-shelves'
import type { ShelfPageView } from '#/platform/sessions'
import { cursorListQuery } from './social-queries'
import { useContext } from 'react'
import type { FilmPage } from '@filmes/engine'
import { type ShowDone } from '#/content/person-action'
import { readShowDone } from '#/content/show-done'
import {
  type FilmNotice,
  type FilmRefusal,
  filmSearch,
} from '#/content/film-search'
import { showSearch } from '#/content/show-search'
import { readTitleBundle } from '#/content/film-page'
import type { TitlePage } from '@filmes/finder/title-page'
import type { PushSettingsView } from '#/platform/push'
import type { SessionLinkView } from '#/platform/session-link'

// What every tab of Meu gosto shows (#1041): her page and her Moderação, as TanStack Query holds them, so switching
// tabs reads only the tab's own data. A post through `useMutationSubmit` marks them stale, and the route reads them
// fresh when she comes from another page. Client-safe.

/** Her Pessoa page. */
const myPageQuery = (person: string) =>
  queryOptions({
    queryKey: ['meu-gosto', 'pagina', person],
    queryFn: () => readPersonPage({ data: person }),
  })

/** Her Moderação: the notice of her hidden Perfil. */
const myModerationQuery = () =>
  queryOptions({
    queryKey: ['meu-gosto', 'moderacao'],
    queryFn: () => readMyModeration(),
  })

/** What a part of Meu gosto loads besides her page and her Moderação:
 * her taste, the films that wait for her in the queue; her Notas, nothing
 * more; her Programas, those; Dados e apps (#1419, its own page), the
 * connector's leftovers and the restore; Conta (its own page), her Perfil's
 * switch, her browsers' Avisos, her Relatórios de falha (#2925) and her
 * connected phones and apps (#2112). */
async function loadMyTastePart(
  part: MyTastePart,
  person: string,
  restaurar?: string,
) {
  switch (part) {
    case 'gosto': {
      const queue = await readQueue()
      return {
        ...NONE,
        // The films of her imports that wait for her in the queue (#274).
        pending:
          queue?.items.filter((item) => item.people.includes(person)).length ??
          0,
      }
    }
    case 'programas':
      return { ...NONE, programs: await readMyPrograms() }
    case 'dados': {
      const [start, restore] = await Promise.all([
        readMyStart(),
        restaurar === undefined
          ? null
          : readRestorePreview({ data: restaurar }),
      ])
      return { ...NONE, start, restore }
    }
    case 'notas':
      return NONE
    case 'conta': {
      const [profile, push, connections, reports] = await Promise.all([
        readProfileSwitch(),
        readPushSettings(),
        readConnections(),
        readFailureReportChoice(),
      ])
      return { ...NONE, profile, push, connections, reports }
    }
  }
}

const NONE = {
  start: undefined,
  pending: 0,
  profile: null,
  programs: null,
  restore: null,
  push: undefined,
  connections: null,
  reports: undefined,
} as const

/** Her page and Moderação, and what the part loads. A switch of tab
 * (`stay`, or its preload from the same page) keeps her page and
 * Moderação from the query cache, which a post marks stale; coming from
 * another page reads them again (#1041). */
export async function loadMyTaste({
  queryClient,
  person,
  part,
  restaurar,
  switching,
}: {
  queryClient: QueryClient
  person: string
  part: MyTastePart
  restaurar?: string
  switching: boolean
}) {
  const fresh = switching ? {} : { staleTime: 0 }
  const [page, moderation, loaded] = await Promise.all([
    queryClient.fetchQuery({ ...myPageQuery(person), ...fresh }),
    queryClient.fetchQuery({ ...myModerationQuery(), ...fresh }),
    loadMyTastePart(part, person, restaurar),
  ])
  return { page, moderation, ...loaded }
}

export type MyTasteData = Awaited<ReturnType<typeof loadMyTaste>>

// What the Session's page reads apart from its loader (#1041): the note a reply left under `?nota=` and the film
// Surpreenda-me drew under `?surpresa=`. None is a loader dep, so changing them never opens the page again (no
// skeleton over the Cartaz): the screen asks for them itself, and the loader fills them on the server for the first
// load and for the page before the JavaScript. Client-safe.

/** The note under `token`. */
export const sessionNoteQuery = (token: string) =>
  queryOptions({
    queryKey: ['sessao', 'nota', token],
    queryFn: () => readSessionNote({ data: token }),
  })

/** The draw of Session `session` after the films of `param` (`sim` for
 * the first): deterministic, so the same address draws the same film. */
export const surpriseQuery = (session: string, param: string) =>
  queryOptions({
    queryKey: ['sessao', 'surpresa', session, param],
    queryFn: () => readSurprise({ data: { session, after: param } }),
  })

export function useOwnerSagas(person?: string) {
  const back = useRouterState({ select: (state) => state.location.href })
  const best = useQuery({
    queryKey: ['saga-cards'],
    queryFn: () => readOwnerSagaCards({ data: { query: null } }),
    staleTime: 5 * 60_000,
  })
  const readers: SagaReaders = {
    search: (query) => readOwnerSagaCards({ data: { query } }),
    films: (saga) => readOwnerSagaFilms({ data: { saga, person } }),
  }
  return {
    sagas: best.data ?? null,
    loading: best.isPending,
    readers,
    action: ownerSagaAction(back, person),
  }
}

// A shelf's own page (#1479) as TanStack Query holds it: one infinite query over the engine's cursor, 24 films a
// page, which the route's loader fills and the grid grows as it scrolls, as the Galeria's (#894). Client-safe.

/** The pages of her shelf `slug`; 'unknown' for one she has none of. */
export const shelfQuery = (slug: string) =>
  cursorListQuery<ShelfPageView | 'unknown'>(
    ['prateleira', slug],
    (cursor) =>
      readShelfPage({
        data: {
          slug,
          cursor: cursor === undefined ? 0 : Number(cursor),
          size: GRID_PAGE,
        },
      }),
    (page) =>
      page === 'unknown' || page.next === null ? null : String(page.next),
  )

// What the Galeria's film sheet reads (#990): the same reads as the film's page, in one query per film, so a poster
// opened twice opens at once. Client-safe.

export type FilmViewData = {
  /** `unknown`: the Catálogo has no such film; null: the engine failed. */
  page: FilmPage | 'unknown' | null
  /** The title page's view model (#2153): Onde assistir, Amigos que
   * viram, the Listas; null when the page is not there. */
  view: TitlePage | null
}

/** Where nothing provides a client (a story, a test), the page's own. */
let fallback: QueryClient | null = null

const fallbackClient = () =>
  (fallback ??= new QueryClient({
    defaultOptions: { queries: { retry: false } },
  }))

/** The client a title's page reads by, on its own and in a sheet. */
export const usePageClient = () =>
  useContext(QueryClientContext) ?? fallbackClient()

export const filmViewQuery = (id: string) =>
  queryOptions({
    queryKey: ['filme', id],
    queryFn: (): Promise<FilmViewData> =>
      readTitleBundle({ data: { id, includeFriends: true } }),
    // The film's sheet is a screen: one slow to open is a Falha (#3167).
    meta: { screen: true },
  })

/** What an action's answer says (a film action's notice or refusal, a
 * show marking's `done`), when it comes back to the title's own page
 * (`/filme/<id>` or `/serie/<id>`); null when it goes elsewhere. */
export function answerOf(
  to: string,
  id: string,
): { notice?: FilmNotice; refusal?: FilmRefusal; done?: ShowDone } | null {
  const url = new URL(to, 'https://filmes.invalid')
  const own = [`/filme/${id}`, `/serie/${id}`].map((path) => encodeURI(path))
  if (!own.includes(url.pathname)) return null
  const query = Object.fromEntries(url.searchParams)
  const { feito, erro } = filmSearch(query)
  return { notice: feito, refusal: erro, done: readShowDone(showSearch(query)) }
}

// The browser's side of "Avisos neste aparelho" (#582, map #457): whether this browser can take web push, its
// subscription, and the posts to `/avisos/inscricao`, which answer with her browsers as they are now. The service
// worker is the app's (`/sw.js`, #576). Browser only.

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
