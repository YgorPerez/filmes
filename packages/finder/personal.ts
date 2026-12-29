// The Entrada pessoal of the Android phone (#2102): the client the phone's screens read Você, Amigos and Listas
// through, and do what they offer (#2155), and the words they say. What `/api/pessoal/*` answers are the site's own
// view models (`social-views.ts`). The native module keeps the tokens; this only sees the code to confirm and the JSON.

import { STATS_KIND_PARAM } from './stats-kind.ts'
import type { KindFields } from './kind-choices.ts'
import { editQueue, type Edit, type Answer } from './edits.ts'
import { shortDate } from './dates.ts'
import {
  choicesPage,
  favoriteSaves,
  type FavoritesSource,
} from './favorites.ts'
import { FEED_ITEM } from './feed-words.ts'
import type { FriendInviteView } from './friend-invite.ts'
import {
  reviewOf,
  householdStatsOf,
  type ReviewTarget,
  statsOf,
} from './personal-stats.ts'
import { statsReads } from './stats-reads.ts'
import type { TitleWriteupsPage } from './title-page.ts'
import {
  type EpisodeChoice,
  type EpisodeTracking,
  toWatchView,
  type ToWatchFields,
} from './to-watch.ts'
import { plural } from './words.ts'
import { shownSessions } from './home-sessions.ts'
import type { SessionRow } from './session-list.ts'
import type { SessionView } from './session-view.ts'
import type { QrPath, SignedPath } from './site-pages.ts'
import type {
  AppServices,
  ServiceAct,
  ServiceActDone,
} from './service-connections.ts'
import type { ServiceId } from '@filmes/engine/service-ids'
import type {
  EpisodeConversation,
  FeedItemView,
  BlockView,
  CompanyView,
  FeedView,
  FollowListView,
  HistoryView,
  ListJsonView,
  ListView,
  ListsView,
  ProfileSearchView,
  ProfileView,
  ReactionsView,
  SocialAction,
  SocialActionResult,
  SocialActions,
  WriteupView,
  WriteupsView,
} from './social-views.ts'

/** A Sessão in a list (#2172). */
export type SessionListed = {
  id: string
  date: string
  active?: string[]
  told?: boolean
  film?: string
  /** How the list draws it (#2981). */
  row: SessionRow
}

type SessionAction =
  | 'sessao-contar'
  | 'sessao-editar'
  | 'sessao-votar'
  | 'sessao-hoje'
  | 'sessao-pedir'

export type PersonalPairing = { code: string; url: string }

/** Where the sign-in stands after the browser: `done` once she confirmed, `unpaired` when she is in and the Casa she
 * chose is not (#3985). */
export type PersonalPoll =
  | 'pending'
  | 'done'
  | 'unpaired'
  | 'expired'
  | 'denied'

type Request = (
  action: 'conta',
  body: Record<string, unknown>,
) => Promise<unknown>

const RETURNS = ['done', 'unpaired', 'none'] as const
const POLLS: readonly PersonalPoll[] = [
  'pending',
  'done',
  'unpaired',
  'expired',
  'denied',
]

/** The answer as `T` when `valid` says it is one, or the error. */
function shaped<T>(value: unknown, what: string, valid: (v: T) => boolean): T {
  const typed = value as T
  if (!value || typeof value !== 'object' || !valid(typed))
    throw new Error(`Invalid ${what} response`)
  return typed
}

const isServices = ({ child, services }: AppServices) =>
  typeof child === 'boolean' &&
  Array.isArray(services) &&
  services.every(({ service }) => typeof service === 'string')

const isPage = (page: { items: unknown; next: unknown }) =>
  Array.isArray(page.items) &&
  (page.next === null || typeof page.next === 'string')

/** The query of a read, without the parts it does not have. */
const query = (fields: Record<string, string | null | undefined | false>) => {
  const present = Object.entries(fields).filter(
    (entry): entry is [string, string] =>
      typeof entry[1] === 'string' && entry[1] !== '',
  )
  return present.length ? { query: Object.fromEntries(present) } : {}
}

export type ShowProgress = {
  person: string
  name: string
  watched: readonly string[]
  next: string | null
}

type Queues = Map<string, ReturnType<typeof editQueue>>

/** `queues`: of the clients of one device, which write the same kept edits. */
export function personalClient(
  request: Request,
  origin = '',
  queues: Queues = new Map(),
) {
  const listeners = new Set<(author: string, sent: number) => void>()
  /** Whether her Conta may open here, and whether the phone is in no Casa
   * (#3198): the native side's word for both (`AccountGuard.kt`). `person`:
   * whose Conta it was when the site last answered (#3199). */
  async function access() {
    const state = (await request('conta', { op: 'estado' })) as {
      signedIn?: unknown
      casa?: unknown
      person?: unknown
    } | null
    return {
      person: typeof state?.person === 'string' ? state.person : undefined,
      signedIn: state?.signedIn === true,
      alone: state?.casa === false,
    }
  }
  const signedIn = async () => (await access()).signedIn
  const read = (
    path: string,
    fields: Record<string, string | null | undefined | false> = {},
  ) => request('conta', { op: 'ler', path, ...query(fields) })
  /** Marks Episódios of a show: what takes it back, or null when she had them all. */
  const mark = async (body: {
    show: string
    person: string
    upTo?: string
    episodes?: readonly string[]
    requestId?: string
  }) =>
    shaped<{ ok: boolean; undo: string | null }>(
      await request('conta', { op: 'agir', path: 'marcar', body }),
      'mark',
      (v) => v.ok && (v.undo === null || typeof v.undo === 'string'),
    ).undo
  /** Where her Favoritos are read and saved, as her own Conta (#3197). */
  const favoritos = favoriteSaves((films) =>
    request('conta', { op: 'agir', path: 'favoritos', body: { films } }),
  )
  const favorites: FavoritesSource = {
    choices: async ({ query: name, after }) =>
      choicesPage(await read('favoritos-titulos', { q: name, antes: after })),
    save: favoritos.save,
  }
  return {
    onSync(listener: (author: string, sent: number) => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    async reconnect() {
      const author = await this.reader()
      if (!author) return
      const sent = await this.edits(author).sync()
      if (author !== (await this.reader())) {
        for (const listener of listeners) listener(author, 0)
        return
      }
      for (const listener of listeners) listener(author, sent)
    },
    origin,
    async reader() {
      return ((await request('conta', { op: 'leitor' })) as { person?: string })
        .person
    },
    edits(person: string) {
      const store = async (rows?: Edit[]) =>
        (await request('conta', { op: 'edicoes', person, rows })) as {
          rows: Edit[]
          id: string
        }
      const queue =
        queues.get(person) ??
        editQueue(
          async () => (await store()).rows,
          async (rows) => {
            await store(rows)
          },
        )
      queues.set(person, queue)
      const send = async (body: Edit): Promise<Answer> => {
        try {
          return (await request('conta', {
            op: 'agir',
            path: 'editar',
            body,
          })) as Answer
        } catch (error) {
          if (
            error instanceof Object &&
            'code' in error &&
            error.code === 'pair'
          )
            return { locked: true }
          return { pending: true }
        }
      }
      return {
        sync: () => queue.sync(person, send),
        pending: () => queue.pending(person),
        discard: (id?: string) => queue.discard(person, id),
        retry: (edit: Edit) => queue.retry(edit, send),
        async save(
          change: (
            | { film: string; input: import('./edits').FilmInput }
            | {
                list: SocialActions['lista-salvar']
                operation?: 'create' | 'delete'
              }
          ) & { version: string },
        ) {
          const { id } = await store()
          return queue.submit({ ...change, id, person }, send)
        },
      }
    },
    tracking(this: void, person: string): EpisodeTracking {
      return {
        async read(id) {
          return shaped<{ person: string; choices: EpisodeChoice[] }>(
            await read('progresso', { id, mostrar: 'episodios' }),
            'episodes',
            (v) => v.person === person && Array.isArray(v.choices),
          ).choices
        },
        async save(show, episode, through, requestId) {
          shaped<{ ok: boolean }>(
            await request('conta', {
              op: 'agir',
              path: 'marcar',
              body: {
                person,
                show,
                episode,
                through,
                requestId,
                tracking: true,
              },
            }),
            'mark',
            (v) => v.ok === true,
          )
        },
      }
    },
    async showProgress(this: void, id: string) {
      return shaped<ShowProgress>(
        await read('progresso', { id }),
        'progress',
        (v) =>
          typeof v.person === 'string' &&
          typeof v.name === 'string' &&
          Array.isArray(v.watched) &&
          (v.next === null || typeof v.next === 'string'),
      )
    },
    async removeEpisode(this: void, person: string, episode: string) {
      shaped<{ ok: boolean }>(
        await request('conta', {
          op: 'agir',
          path: 'marcar',
          body: { person, remove: episode },
        }),
        'remove episode',
        (v) => v.ok === true,
      )
    },
    async markThrough(
      this: void,
      show: string,
      person: string,
      upTo: string,
      requestId?: string,
    ) {
      return mark({ show, person, upTo, requestId })
    },
    /** Vi esta parte (#4228): the Episódios of a part. */
    async markPart(
      this: void,
      show: string,
      person: string,
      episodes: readonly string[],
      requestId?: string,
    ) {
      return mark({ show, person, episodes, requestId })
    },
    async undoMark(this: void, show: string, person: string, undo: string) {
      shaped<{ ok: boolean }>(
        await request('conta', {
          op: 'agir',
          path: 'marcar',
          body: { show, person, undo },
        }),
        'undo',
        (v) => v.ok === true,
      )
    },
    /** Her Conta approves the page that edits her profile: with `inUse`, the
     * profile she is in, or once the browser confirmed her for this page. The
     * phone checks both, and `absent` asks for the browser (#3198). */
    async authorizeProfile(this: void, device: string, inUse?: string) {
      if (!(await signedIn())) return 'absent' as const
      const { ok, confirm } = ((await request('conta', {
        op: 'autorizar-perfil',
        device,
        person: inUse,
      })) ?? {}) as { ok?: unknown; confirm?: unknown }
      if (ok === true) return 'approved' as const
      return confirm === true ? ('absent' as const) : ('denied' as const)
    },
    access,
    signedIn,
    async start(this: void): Promise<PersonalPairing> {
      const { code, url } = (await request('conta', {
        op: 'entrar',
      })) as PersonalPairing
      if (typeof code !== 'string' || typeof url !== 'string')
        throw new Error('Invalid sign-in response')
      return { code, url }
    },
    /** Opens the site in her browser, where she confirms once (#3198). */
    async askBrowser(this: void) {
      await request('conta', { op: 'continuar' })
    },
    /** The link the browser came back with: `none` when this phone did not ask for it, `unpaired` when she is in and
     * the Casa she chose is not (#3199). */
    async comeBack(this: void, link: string) {
      const { status } = (await request('conta', { op: 'voltar', link })) as {
        status?: string
      }
      return RETURNS.find((known) => known === status) ?? 'expired'
    },
    async poll(this: void): Promise<PersonalPoll> {
      const { status } = (await request('conta', { op: 'confirmar' })) as {
        status?: PersonalPoll
      }
      return status && POLLS.includes(status) ? status : 'expired'
    },
    /** Her Perfil, or with `of` another's as she sees it; `asFollower` reads hers as her followers do. */
    async profile(this: void, of?: string | null, asFollower = false) {
      await favoritos.settled()
      return shaped<ProfileView>(
        await read('perfil', { de: of, como: asFollower && 'seguidor' }),
        'profile',
        (view) =>
          typeof view.profile?.handle === 'string' && Array.isArray(view.lists),
      )
    },
    /** A page of Para ver [to watch], in all her Casas (#3684). */
    async toWatch(this: void, fields: ToWatchFields, cursor?: string) {
      return toWatchView(await read('para-ver', { ...fields, cursor }))
    },
    async hideProgress(this: void, person: string, film: string) {
      shaped<{ ok: boolean }>(
        await request('conta', {
          op: 'agir',
          path: 'marcar',
          body: { person, hide: film },
        }),
        'hide',
        (v) => v.ok === true,
      )
    },
    async history(
      this: void,
      before?: string | null,
      of?: string | null,
      asFollower = false,
      kinds?: KindFields,
    ) {
      return shaped<HistoryView>(
        await read('historico', {
          antes: before,
          de: of,
          como: asFollower && 'seguidor',
          ...kinds,
        }),
        'history',
        (page) => isPage(page) && typeof page.total === 'number',
      )
    },
    /** A private review. Only the address for recipients may leave this device. */
    async review(this: void, target: ReviewTarget) {
      return reviewOf(
        await read('estatisticas', {
          ano: String(target.year),
          retrospectiva: '1',
          ...('person' in target
            ? {
                p: target.person,
                alvo: target.kind && STATS_KIND_PARAM[target.kind],
              }
            : { casa: target.household }),
        }),
        target,
      )
    },
    async householdStats(this: void, household: string, year: number | null) {
      return householdStatsOf(
        await read('estatisticas', {
          casa: household,
          ano: year === null ? null : String(year),
        }),
        household,
        year,
      )
    },
    /** Her Estatísticas of a year, or of all time without one (#2113). */
    async stats(this: void, year?: number | null, people?: string[]) {
      return statsOf(
        await read('estatisticas', {
          p: people?.join(','),
          ano: year ? String(year) : null,
        }),
      )
    },
    /** Her whole Estatísticas, a page at a time (#3195). */
    statsPages: statsReads((asked) => read('estatisticas', asked)),
    async listFilms(this: void, query: string) {
      const result = (await read('lista-filmes', { q: query })) as {
        films: {
          id: string
          title: string
          year: number | null
          kind: 'film' | 'show'
          anime?: true
        }[]
      }
      if (!Array.isArray(result.films)) throw new Error('Invalid films')
      return result.films
    },
    /** Her Listas, or with `of` the ones of that Perfil she may see. */
    async lists(this: void, of?: string | null) {
      return shaped<ListsView>(
        await read('listas', { de: of }),
        'lists',
        (view) => typeof view.person === 'string' && Array.isArray(view.lists),
      )
    },
    /** One Lista, at its owner's Perfil. */
    async list(this: void, id: string, owner?: string | null) {
      return shaped<ListView>(
        await read('lista', { id, de: owner }),
        'list',
        (view) =>
          typeof view.list?.id === 'string' && Array.isArray(view.list.items),
      )
    },
    async feed(this: void, before?: string | null) {
      return shaped<FeedView>(
        // Finders from before the blocks (#2960) do not ask for them.
        await read('feed', { antes: before, blocos: '1' }),
        'feed',
        isPage,
      )
    },
    /** A page of a block's films, at its Perfil. */
    async block(this: void, of: string, id: string, before?: string | null) {
      return shaped<BlockView>(
        await read('bloco', { de: of, id, antes: before }),
        'block',
        (view) => Array.isArray(view.block?.watches),
      )
    },
    async writeups(this: void, before?: string | null) {
      return shaped<WriteupsView>(
        await read('resenhas', { antes: before }),
        'writeups',
        isPage,
      )
    },
    /** A page of the Resenhas of one title, on its page (#3832). */
    async titleWriteups(this: void, id: string, before?: string | null) {
      return shaped<TitleWriteupsPage>(
        await read('resenhas', { id, antes: before }),
        'writeups',
        // A site from before them answers with everyone's Resenhas.
        (view) => isPage(view) && typeof view.canReact === 'boolean',
      )
    },
    /** Who follows the Perfil (`followers`) or whom it follows, a page at a time. */
    async follows(
      this: void,
      of: string,
      side: 'followers' | 'following',
      page = 1,
    ) {
      return shaped<FollowListView>(
        await read(side === 'followers' ? 'seguidores' : 'seguindo', {
          de: of,
          pag: page > 1 && String(page),
        }),
        'follows',
        (view) => Array.isArray(view.list?.people),
      )
    },
    /** Adicionar amigos: the Perfis a text finds or, without one, the suggested ones. */
    async people(this: void, text = '') {
      return shaped<ProfileSearchView>(
        await read('pessoas', { q: text.trim() }),
        'people',
        (view) =>
          Array.isArray(view.results) && Array.isArray(view.suggestions),
      )
    },
    /** Her Convite de amizade (#3201). */
    async invite(this: void) {
      return shaped<FriendInviteView>(
        await read('convite'),
        'invite',
        (view) => typeof view.profile === 'string',
      )
    },
    /** An item's Curtidas and comments. */
    async conversation(
      this: void,
      target: string,
      reveal: boolean,
      page: number,
    ) {
      return shaped<EpisodeConversation>(
        await read('conversa', {
          alvo: target,
          mostrar: reveal && 'sim',
          pag: String(page),
        }),
        'conversation',
        (view) =>
          typeof view.watched === 'boolean' && Array.isArray(view.comments),
      )
    },
    async reactions(this: void, target: string) {
      return shaped<ReactionsView>(
        await read('reacoes', { alvo: target }),
        'reactions',
        (view) =>
          typeof view.hearts === 'number' && Array.isArray(view.comments),
      )
    },
    /** One action, as her Conta: done (with the id of a Lista it made), or the error. */
    async act<A extends SocialAction>(
      this: void,
      action: A,
      body: SocialActions[A],
    ) {
      const done = (await request('conta', {
        op: 'agir',
        path: action,
        body,
      })) as SocialActionResult
      if (!done || !('ok' in done)) throw new Error('Invalid action response')
      return done
    },
    favorites,
    /** Tonight's Sessão and the last one, for Início (#2944). */
    async homeSessions(this: void) {
      return shownSessions(await read('sessoes', { como: 'inicio' }))
    },
    /** The open Sessões she sees (#2172). */
    async sessions(this: void) {
      return shaped<{ sessions: SessionListed[] }>(
        await read('sessoes'),
        'sessions',
        (view) => Array.isArray(view.sessions),
      ).sessions
    },
    /** A Sessão as she sees it; null while it is still `revision`. */
    async session(this: void, id: string, revision?: string) {
      const view = shaped<SessionView | { same: true }>(
        await read('sessao', { id, revisao: revision }),
        'session',
        (v) => 'same' in v || Array.isArray(v.cards),
      )
      return 'same' in view ? null : view
    },
    /** Her Voto, her Hoje é este or her O que assistir?, as herself (#2172). */
    async sessionAct(this: void, action: SessionAction, body: object) {
      const done = (await request('conta', {
        op: 'agir',
        path: action,
        body,
      })) as { ok?: true; id?: string; error?: string }
      if (!done?.ok) throw new Error(done?.error ?? 'Invalid action response')
      return done
    },
    async importFile(person: string, input: Record<string, unknown>) {
      // The device refuses her file until the site said whose Conta this is,
      // which a start without connection has not read yet (#5146).
      if ((await this.reader()) !== person) await read('perfil')
      return request('conta', {
        op: 'agir',
        path: 'importar',
        body: { ...input, person },
      })
    },
    /** Opens a page of the site in the browser, signed in as her (#2173): the native side asks the server for a
     * one-use link with her token and opens it, so the link never reaches JS. `person`: whose profile is open, which
     * a QR's page needs to open as her in a Casa. */
    async openSite(this: void, path: SignedPath | QrPath, person?: string) {
      await request('conta', { op: 'site', path, person })
    },
    /** Her connected services (#4231). */
    async services(this: void) {
      return shaped<AppServices>(await read('servicos'), 'services', isServices)
    },
    /** One step on one of them. A password in `act` goes to the site once, and
     * is kept nowhere on the way. */
    async serviceAct(this: void, service: ServiceId, act: ServiceAct) {
      return shaped<ServiceActDone>(
        await request('conta', {
          op: 'agir',
          path: 'servico',
          body: { service, ...act },
        }),
        'service',
        ({ page }) => !!page && isServices(page),
      )
    },
    async signOut(this: void) {
      await request('conta', { op: 'sair' })
    },
  }
}

export type PersonalClient = ReturnType<typeof personalClient>

/** What a `PersonalClient` asks of her Conta, asked instead of the Casa for the
 * profile of `person`, which this phone has open (#3680). Nobody signed in
 * there: a page of the site and the steps of a sign-in are refused here, and by
 * the server. */
export function openedProfile(
  request: (
    action: 'conta' | 'pessoal',
    body: Record<string, unknown>,
  ) => Promise<unknown>,
  person: string,
): Request {
  return async (_, body) => {
    switch (body.op) {
      case 'estado':
        return { signedIn: true, casa: true, person }
      case 'leitor':
        return { person }
      // The phone keeps them by Pessoa, whoever sends them.
      case 'edicoes':
        return request('conta', { ...body, person })
      case 'ler':
      case 'agir':
        return request('pessoal', { person, ...body })
      default:
        throw Object.assign(new Error('Not signed in as her'), {
          code: 'refused',
        })
    }
  }
}

/** "20/11/2026", as a field takes a day. */
export const dayText = (day: string) => {
  const [year, month, date] = day.split('-')
  return `${date}/${month}/${year}`
}

/** The follow button of a Perfil, in the site's words: "Seguir", or "Você segue Ana." with "Deixar de seguir". */
export function followWords(name: string, following: boolean) {
  return following
    ? { state: `Você segue ${name}.`, action: 'Deixar de seguir' }
    : { state: null, action: 'Seguir' }
}

/** What the phone saves of a Lista: the whole of it, as the site's editor does. */
export function listSaveBody(
  list: ListJsonView,
  change: Partial<SocialActions['lista-salvar']> = {},
): SocialActions['lista-salvar'] {
  return {
    id: list.id,
    title: list.title,
    description: list.description,
    ranked: list.ranked,
    visibility: list.visibility,
    items: list.items.map(({ film, note }) => ({ film, note })),
    ...change,
  }
}

/** The films of a Lista with the one at `index` moved by `by` places ("Subir", "Descer"); the same list at an end. */
export function moveItem<T>(
  items: readonly T[],
  index: number,
  by: -1 | 1,
): T[] {
  const to = index + by
  if (to < 0 || to >= items.length || index < 0 || index >= items.length)
    return [...items]
  const moved = [...items]
  const [item] = moved.splice(index, 1)
  moved.splice(to, 0, item as T)
  return moved
}

/** The pages read so far, with the next one appended: its `next` and the rest of it (a history's `total`). */
export function appendPage<
  P extends { items: readonly unknown[]; next: string | null },
>(shown: P | null, page: P): P {
  return shown ? { ...page, items: [...shown.items, ...page.items] } : page
}

/** "com você, Caio e mais 2 pessoas", as the site's Feed says who watched with her; `null` for nobody. */
export function companyText({ named, you, others }: CompanyView) {
  return FEED_ITEM.with(
    named.map((person) => person.name),
    you,
    others,
  )
}

/** The line that opens a Feed item, in the site's words: "Ana viu", "Ana reviu", "Ana viu 3 filmes", "Ana criou uma
 * Lista", "Ana mudou uma Lista". */
export function feedHeadline(item: FeedItemView) {
  const name = item.person.name
  switch (item.kind) {
    case 'block':
      return FEED_ITEM.watchedMany(name, item.films)
    case 'list':
      return FEED_ITEM.list(name, item.list.created)
    default:
      return FEED_ITEM.watched(name, item.watch.rewatch)
  }
}

/** The line under a Feed item's headline: the day, where from, with whom, or what the Lista has. */
export function feedDetails(item: Exclude<FeedItemView, { kind: 'block' }>) {
  switch (item.kind) {
    case 'list':
      return [
        FEED_ITEM.films(item.list.films),
        item.list.ranked && FEED_ITEM.ranked,
      ]
        .filter(Boolean)
        .join(' · ')
    case 'session':
      return [
        item.watch.day
          ? `numa Sessão em ${shortDate(item.watch.day)}`
          : 'numa Sessão',
        companyText(item.with),
      ]
        .filter(Boolean)
        .join(' · ')
    case 'watch': {
      const { day, source } = item.watch
      const on = day && shortDate(day)
      return FEED_ITEM.when(
        on,
        on,
        source.kind in FEED_ITEM.sources ? source.kind : null,
      )
    }
  }
}

/** The same target as the feed, including her own Lista for comments. */
export function listReaction(list: ListJsonView, me: string) {
  return list.visibility === 'public'
    ? { target: `list:${list.id}`, title: list.title, own: list.owner === me }
    : null
}

/** What a Curtida or a comment on a Feed item names: the watch's, the block's, or the Lista's. */
export function feedTarget(item: FeedItemView) {
  switch (item.kind) {
    case 'list':
      return `list:${item.list.id}`
    case 'block':
      return item.target
    default:
      return item.watch.target
  }
}

/** "2 Curtidas · 1 comentário"; empty with none. */
export function countsText(
  counts: { hearts: number; comments: number } | undefined,
) {
  if (!counts) return ''
  return [
    counts.hearts > 0 && plural(counts.hearts, 'Curtida', 'Curtidas'),
    counts.comments > 0 && plural(counts.comments, 'comentário', 'comentários'),
  ]
    .filter(Boolean)
    .join(' · ')
}

/** The line under a Resenha's title: who, the day and Reprise. */
export function writeupDetails(writeup: WriteupView) {
  const { watch } = writeup
  return [
    writeup.person.name,
    watch.day ? shortDate(watch.day) : FEED_ITEM.forgot,
    watch.rewatch && 'Reprise',
  ]
    .filter(Boolean)
    .join(' · ')
}

/** Where she stands: out, or in with her Perfil (Favoritos and Listas) and the first page of her Histórico. A refused
 * sign-in (`pair`) is out. `viewer` is the profile in use; with no Casa there is no other. */
export async function signedInState(account: PersonalClient, viewer?: string) {
  try {
    const { signedIn, alone } = await account.access()
    if (!signedIn) return { kind: 'out' } as const
    if (!viewer && !alone) return { kind: 'locked' } as const
    // Only the verified profile unlocks this reader's saved history.
    const profile = await account.profile()
    if (viewer && profile.profile.handle !== viewer)
      return { kind: 'locked' } as const
    const history = await account.history()
    return { kind: 'in', profile, history } as const
  } catch (error) {
    const code =
      error instanceof Object && 'code' in error ? error.code : undefined
    return { kind: code === 'pair' ? ('out' as const) : ('error' as const) }
  }
}
