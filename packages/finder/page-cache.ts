// What she has seen, kept on the device across launches (#2152): each page's
// view model (ADR 0017) as the server sent it, under the read that asked for
// it. A kept page shows at once, and the network refreshes it behind.

import type { Wait } from './page-read.ts'

type Body = Record<string, unknown> | undefined
type Request = (
  action: string,
  body?: Record<string, unknown>,
  wait?: Wait,
) => Promise<unknown>

/** A page as it was kept, with when it came from the server. */
export type SavedPage = {
  page: unknown
  savedAt: string
  hideSpoilers?: boolean
}

/** Where the pages stay between launches: on Android, files of the app. */
export type PageStore = {
  read(key: string): Promise<SavedPage | null>
  write(key: string, page: SavedPage): Promise<void>
  /** Forgets every page whose key starts with `prefix` ('' for all). */
  clear(prefix: string): Promise<void>
  /** Forgets every page read for `person`, alone or in a group (#2170). */
  forgetPerson(person: string): Promise<void>
}

/** What the app hears while it shows kept pages. */
export type PageEvent =
  | { kind: 'profiles' }
  /** A newer copy of a page came: read the page again. */
  | { kind: 'fresh'; key: string }
  | { kind: 'saved'; key: string; savedAt: string }
  /** The server answered with the page she already sees. */
  | { kind: 'current'; key: string }
  /** The server did not answer: what she sees was saved on `savedAt`. */
  | { kind: 'offline'; savedAt: string }
  | { kind: 'online' }
  | { kind: 'revoked'; key: string }
  /** The server refused the Casa (`personal: false`) or her Conta: its
   * pages are gone. */
  | { kind: 'refused'; personal: boolean }

/** What starts the key of what the app keeps of her Conta beside its pages:
 * what she does with it does not change that, and it goes when she signs
 * out. */
export const HERS = 'dela:'

/** Her Conta's pages: Você, Histórico, Listas and one Lista, and Para ver
 * [to watch] as it opens, with no filter (#3684). */
const PERSONAL = new Set(['perfil', 'historico', 'listas', 'lista', 'para-ver'])

const personalPage = (body: Body) =>
  body?.op === 'ler' &&
  PERSONAL.has(String(body.path)) &&
  !(body.path === 'para-ver' && body.query) &&
  !(body.query instanceof Object && 'antes' in body.query)

/** Whether `action` is about what is hers: as her own Conta (`conta`), or in
 * her profile, by the Casa (`pessoal`, #3680). */
const isPersonal = (action: string) =>
  action === 'conta' || action === 'pessoal'

/** Whether `key` is of a page of hers. */
export const personalKey = (key: string) =>
  isPersonal(key.slice(0, key.indexOf(':')))

/** Each read that is a page to keep, by action: the Casa's profiles, Início
 * (her shelves, a group's recommendation), a title page and its seasons, and
 * what is hers. A next page of a list (`antes`) is not kept. */
const PAGES: Readonly<Record<string, (body: Body) => boolean>> = {
  perfis: () => true,
  prateleiras: () => true,
  sessao: () => true,
  episodios: (body) => !body?.reveal,
  // A title page she opened (#2153); never its Notícias (#3850), which the
  // Guardian's terms let nobody keep for a day, nor the reviews from Trakt
  // (#3833), which the server keeps for a week and no later.
  // A page or a part read for several people is never kept, as what it hides
  // changes with each one; a person's page is, and is read again each time.
  titulo: (body) =>
    (!body?.attendees || body.part === 'name' || body.part === 'biography') &&
    body?.part !== 'trailer' &&
    body?.part !== 'news' &&
    body?.part !== 'outside',
  conta: personalPage,
  pessoal: personalPage,
  // The TV's Para ver, as it opens.
  'para-ver': (body) =>
    Object.keys(body ?? {}).every((key) =>
      ['person', 'attendees'].includes(key),
    ),
}

/** What the keys of `person`'s Para ver start with: the TV's, the phone's by
 * the Casa, and as her own Conta. */
const toWatchKeys = (person: string) => {
  const who = `{"person":${JSON.stringify(person)}`
  const read = '"op":"ler","path":"para-ver"'
  return [`para-ver:${who}`, `pessoal:${who},${read}`, `conta:{${read}`]
}

/** Whether `key` is of a Para ver. */
export const toWatchKey = (key: string) =>
  key.startsWith('para-ver:') ||
  (personalKey(key) && key.includes('"op":"ler","path":"para-ver"'))

/** What else she does by the Casa that takes a title out of Para ver, or puts
 * one in: out of Continuar assistindo, an episode not seen, an entry of the
 * Diário changed. */
const changesToWatch = (action: string, body: Record<string, unknown>) =>
  action === 'remover' ||
  action === 'desmarcar-episodio' ||
  (action === 'diario' && 'entry' in body)

/** The key a page is kept under, or nothing for a read that is not one. */
export function pageKey(action: string, body?: Body) {
  if (action === 'buscar' || (action === 'explorar' && body?.filters))
    return action + ':' + JSON.stringify(body)
  if (!PAGES[action]?.(body)) return undefined
  return `${action}:${JSON.stringify(body ?? {})}`
}

function readers(body: Body): unknown[] {
  const group = (body?.filters as { grupo?: unknown } | undefined)?.grupo
  return [
    ...(body?.person ? [body.person] : []),
    ...(Array.isArray(body?.attendees) ? body.attendees : []),
    ...(typeof group === 'string' && group ? group.split(',') : []),
  ]
}

/** Whether the page kept under `key` was read for `person`: hers, or a
 * group's she was in. */
export function pageOf(key: string, person: string) {
  try {
    const body: unknown = JSON.parse(key.slice(key.indexOf(':') + 1))
    if (!(body instanceof Object)) return false
    return readers(body as Body).includes(person)
  } catch {
    return false
  }
}

/** A copy fetched this recently is shown as it is, without asking again. */
export const FRESH_MS = 60_000

function namespace(key: string) {
  const body = JSON.parse(key.slice(key.indexOf(':') + 1)) as {
    account?: string
    person?: string
    attendees?: string[]
  }
  return body.account
    ? 'account:' + body.account
    : 'profile:' + (body.person ?? body.attendees?.[0] ?? '')
}

const codeOf = (error: unknown) =>
  error instanceof Object && 'code' in error ? error.code : undefined

/** `request`, with each page kept in `store`: a kept page answers at once
 * and is refreshed behind; `listen` hears when a newer copy came, or when
 * the server did not answer. Nothing kept, it waits for the network. */
export function savedPages(
  request: Request,
  store: PageStore,
  now: () => Date = () => new Date(),
) {
  const fetched = new Map<
    string,
    { page: unknown; at: number; owner: string }
  >()
  /** The refreshes under way, each with what will have gone wrong. */
  const asking = new Map<string, Promise<unknown>>()
  // A title read begun before a viewing was saved can still arrive afterwards,
  // and so can shelves asked for before the live ones that came first (#3422).
  let viewingRevision = 0
  let shelvesRevision = 0
  let toWatchRevision = 0
  const revisionOf = (key: string) => {
    if (key.startsWith('titulo:')) return viewingRevision
    if (toWatchKey(key)) return toWatchRevision
    return key.startsWith('prateleiras:') ? shelvesRevision : 0
  }
  const listeners = new Set<(event: PageEvent) => void>()
  let offline = false
  const emit = (event: PageEvent) => {
    for (const listener of listeners) listener(event)
  }

  async function keep(key: string, page: unknown, revision: number) {
    if (revision !== revisionOf(key)) return false
    if (
      key.startsWith('explorar:') &&
      page instanceof Object &&
      'computing' in page &&
      page.computing
    )
      return false
    const savedAt = now().toISOString()
    fetched.delete(key)
    const owner = namespace(key)
    const keys = [...fetched].filter(([, value]) => value.owner === owner)
    if (keys.length >= 50) fetched.delete(keys[0][0])
    fetched.set(key, { page, owner, at: now().getTime() })
    void store.write(key, { page, savedAt }).catch(() => undefined)
    if (offline) {
      offline = false
      emit({ kind: 'online' })
    }
    return true
  }

  /** Forgets the kept pages under `prefix`, here and in the store. */
  async function forget(prefix: string) {
    for (const kept of fetched.keys())
      if (kept.startsWith(prefix)) fetched.delete(kept)
    await store.clear(prefix).catch(() => undefined)
  }

  const forgetAccount = async () => {
    await Promise.all([forget('conta:'), forget(HERS)])
  }

  async function refused(key: string) {
    const personal = key.startsWith('conta:')
    await (personal ? forgetAccount() : forget(''))
    emit({ kind: 'refused', personal })
  }

  /** What went wrong, or undefined once the server answered. */
  async function refresh(
    key: string,
    saved: SavedPage,
    action: string,
    body: Body,
    revision: number,
  ) {
    try {
      const page = await request(action, body)
      const changed = JSON.stringify(page) !== JSON.stringify(saved.page)
      const kept = await keep(key, page, revision)
      if (kept) emit({ kind: changed ? 'fresh' : 'current', key })
      return undefined
    } catch (error) {
      if (['missing', 'refused'].includes(String(codeOf(error)))) {
        await forget(key)
        emit({ kind: 'revoked', key })
      } else if (codeOf(error) === 'pair') await refused(key)
      else if (
        !(error instanceof Error && error.message === 'Profile changed')
      ) {
        offline = true
        emit({ kind: 'offline', savedAt: saved.savedAt })
      }
      return error
    } finally {
      asking.delete(key)
    }
  }

  return {
    rememberProfile(account: string, page: unknown) {
      const key = pageKey('conta', { op: 'ler', path: 'perfil', account })!
      return keep(key, page, revisionOf(key))
    },
    invalidate: () => {
      fetched.clear()
      offline = false
      emit({ kind: 'profiles' })
    },
    clear: () => {
      offline = false
      return forget('')
    },
    clearAccount: () => {
      offline = false
      return forgetAccount()
    },
    forgetTitle(person: string, film: string) {
      viewingRevision++
      const page = { person, film }
      return Promise.all([
        forget(pageKey('titulo', page)!),
        // Her Nota of a part is on the list of them (#4228).
        forget(pageKey('titulo', { ...page, part: 'parts' })!),
      ])
    },
    /** Para ver of `person` is read again: she played or marked something. */
    async forgetToWatch(this: void, person: string) {
      toWatchRevision++
      await Promise.all(toWatchKeys(person).map(forget))
    },
    async request(
      this: void,
      action: string,
      body?: Body,
      wait?: Wait,
      fresh = false,
    ) {
      // What she does with what is hers (#2155) changes what its pages show.
      if (isPersonal(action) && body?.op === 'agir') {
        if (offline && body.path !== 'editar')
          throw Object.assign(new Error('Read only'), { code: 'offline' })
        const done = await request(action, body)
        toWatchRevision++
        if (body.path === 'editar') {
          const edit = body.body as { film?: string; person: string }
          if (edit.film) viewingRevision++
          if (edit.film)
            await forget(
              pageKey('titulo', { person: edit.person, film: edit.film })!,
            )
          offline = false
        }
        await forget(
          action === 'conta'
            ? 'conta:'
            : `pessoal:{"person":${JSON.stringify(body.person)}`,
        )
        return done
      }
      const key = pageKey(action, body)
      if (!key) return request(action, body)
      // A previous reader grant cannot authorize a newly private Lista.
      const query = body?.query as Record<string, unknown> | undefined
      const shared =
        isPersonal(action) &&
        typeof query?.de === 'string' &&
        query.de !== (body?.account ?? body?.person) &&
        ['perfil', 'listas', 'lista'].includes(String(body?.path))
      if (shared) {
        try {
          const page = await request(action, body)
          await keep(key, page, revisionOf(key))
          return page
        } catch (error) {
          if (['missing', 'refused'].includes(String(codeOf(error)))) {
            await forget(key)
            emit({ kind: 'revoked', key })
          }
          if (codeOf(error) !== 'offline') throw error
          const saved = await store.read(key)
          if (
            !saved ||
            now().getTime() - Date.parse(saved.savedAt) >= 7 * 86400000
          )
            throw error
          offline = true
          emit({ kind: 'offline', savedAt: saved.savedAt })
          return saved.page
        }
      }
      // A group can have a new age limit or a newly locked member, even
      // when the same chooser opened this page a moment ago.
      const groupCredits =
        action === 'titulo' &&
        (body?.part === 'name' || body?.part === 'biography') &&
        Array.isArray(body.attendees)
      if (fresh || groupCredits) {
        const revision = revisionOf(key)
        const page = await request(action, body, wait)
        const shelves = key.startsWith('prateleiras:')
        if (shelves) shelvesRevision++
        await keep(key, page, shelves ? shelvesRevision : revision)
        return page
      }
      const recent = fetched.get(key)
      if (recent) {
        const elapsed = now().getTime() - recent.at
        if (elapsed >= 0 && elapsed < FRESH_MS) return recent.page
      }
      const revision = revisionOf(key)
      const saved = await store.read(key).catch((error: unknown) => {
        if (error instanceof Error && error.message === 'Profile changed')
          throw error
        return null
      })
      const age = saved ? now().getTime() - Date.parse(saved.savedAt) : NaN
      if (!saved || !(age >= 0 && age < 7 * 86400000)) {
        if (saved) await forget(key)
        const page = await request(action, body, wait)
        await keep(key, page, revision)
        return page
      }
      emit({ kind: 'saved', key, savedAt: saved.savedAt })
      if (!asking.has(key))
        asking.set(key, refresh(key, saved, action, body, revision))
      return saved.page
    },
    /** The refresh under way behind the kept copy of a page, if there is one:
     * it ends with what went wrong, or with nothing. */
    behind(this: void, action: string, body?: Body) {
      return asking.get(pageKey(action, body) ?? '')
    },
    /** "Sair do perfil" (#2170): her pages go, so the next person on a
     * shared phone does not see them. */
    async forgetPerson(this: void, person: string) {
      for (const kept of fetched.keys())
        if (pageOf(kept, person)) fetched.delete(kept)
      await store.forgetPerson(person).catch(() => undefined)
    },
    /** Hears each `PageEvent`; returns how to stop. */
    listen(this: void, listener: (event: PageEvent) => void) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
  }
}

export type SavedPages = ReturnType<typeof savedPages>

/** When a page she sees was saved: the day and the minute. */
export function savedOn(savedAt: string) {
  return new Date(savedAt).toLocaleString('pt-BR', {
    dateStyle: 'short',
    timeStyle: 'short',
  })
}

/** The discreet line over a kept page the server did not refresh. */
export function offlineNote(savedAt: string) {
  const day = new Date(savedAt)
  const two = (n: number) => String(n).padStart(2, '0')
  const date = `${two(day.getDate())}/${two(day.getMonth() + 1)}/${day.getFullYear()}`
  return `Sem conexão · salvo em ${date}`
}

/** The pages kept by the Android app (`SavedPages`), through the bridge. */
export function devicePageStore(
  call: (action: 'pagina', body: string) => Promise<string>,
): PageStore {
  const send = (body: Record<string, unknown>) =>
    call('pagina', JSON.stringify(body))
  return {
    read: async (key) =>
      JSON.parse(await send({ op: 'ler', key })) as SavedPage | null,
    write: async (key, saved) =>
      void (await send({ op: 'gravar', key, saved })),
    clear: async (prefix) => void (await send({ op: 'esquecer', prefix })),
    forgetPerson: async (person) =>
      void (await send({ op: 'esquecer', person })),
  }
}

/** A disk hit cannot establish access. Verify the Casa first and do not reuse
 * a PIN proof or the personal account across launches. */
export function authorizedPages(
  request: Request,
  store: PageStore,
  now: () => Date = () => new Date(),
) {
  let protectedProfiles = new Set<string>()
  const covered = (key: string) =>
    (key.startsWith('episodios:') ||
      key.startsWith('prateleiras:') ||
      key.startsWith('titulo:') ||
      toWatchKey(key)) &&
    [...protectedProfiles].some((person) => pageOf(key, person))
  let unlocked = new Set<string>()
  // Who has a PIN, and whose is due now. Each reading of the profiles makes
  // every PIN due again, whether or not its answer comes.
  let withPin = new Set<string>()
  let locked = new Set<string>()
  let generation = 0
  /** The last reading of the profiles, until it is over. */
  let reading: Promise<unknown> | undefined
  let account: string | undefined
  const cache = savedPages(
    async (action, body, wait) => {
      const version = generation
      const payload = action === 'conta' && body ? { ...body } : body
      if (action === 'conta' && payload) delete payload.account
      const result = await request(action, payload, wait).catch(
        (error: unknown) => {
          if (version !== generation) throw new Error('Profile changed')
          throw error
        },
      )
      if (version !== generation) throw new Error('Profile changed')
      return result
    },
    {
      ...store,
      write: (key, saved) =>
        store.write(
          key,
          covered(key) ? { ...saved, hideSpoilers: true } : saved,
        ),
      async read(key) {
        const version = generation
        const result = await store.read(key).catch(() => null)
        if (version !== generation) throw new Error('Profile changed')
        return !!result?.hideSpoilers === covered(key) ? result : null
      },
    },
    now,
  )
  function reset() {
    generation++
    account = undefined
    unlocked.clear()
    protectedProfiles.clear()
    withPin.clear()
    locked.clear()
    return cache.clear()
  }
  cache.listen((event) => {
    if (event.kind === 'refused') {
      generation++
      account = undefined
    }
    if (event.kind === 'refused' && !event.personal) {
      unlocked.clear()
    }
  })
  // A local OAuth record only proves a previous login. An authenticated
  // read of her own profile establishes the namespace for this launch.
  async function personal(body: Body) {
    if (['entrar', 'continuar', 'sair'].includes(String(body?.op))) {
      generation++
      account = undefined
      await cache.clearAccount()
    }
    const version = generation
    try {
      const result = account
        ? await cache.request('conta', { ...body, account })
        : await request('conta', body)
      if (version !== generation) throw new Error('Profile changed')
      if (body?.op === 'ler' && body.path === 'perfil' && !body.query) {
        const handle = (result as { profile?: { handle?: unknown } })?.profile
          ?.handle
        if (typeof handle === 'string' && handle) {
          if (!account) await cache.rememberProfile(handle, result)
          if (version !== generation) throw new Error('Profile changed')
          account = handle
        }
      }
      return result
    } catch (error) {
      if (codeOf(error) === 'pair') {
        generation++
        account = undefined
        await cache.clearAccount()
      }
      throw error
    }
  }
  /** The Casa's profiles, which makes every PIN due again. */
  async function profiles(body: Body) {
    const version = ++generation
    const previous = unlocked
    unlocked = new Set()
    locked = new Set(withPin)
    cache.invalidate()
    try {
      const result = (await request('perfis', body)) as {
        profiles?: {
          locked?: boolean
          person: string
          playbackProfile?: { hideSpoilers?: boolean }
        }[]
      }
      if (version !== generation) throw new Error('Profile changed')
      protectedProfiles = new Set(
        result.profiles
          ?.filter((p) => p.playbackProfile?.hideSpoilers)
          .map((p) => p.person),
      )
      unlocked = new Set(
        result.profiles?.filter((p) => !p.locked).map((p) => p.person),
      )
      withPin = new Set(
        result.profiles?.filter((p) => p.locked).map((p) => p.person),
      )
      locked = new Set(withPin)
      await Promise.all(
        [...previous]
          .filter((person) => !unlocked.has(person))
          .map((person) => cache.forgetPerson(person)),
      )
      if (version !== generation) throw new Error('Profile changed')
      return result
    } catch (error) {
      if (codeOf(error) === 'pair') await reset()
      throw error
    }
  }
  return {
    ...cache,
    reset,
    /** Whether the PIN of any of `people` is due: the server refuses what is
     * asked for them until it is given. */
    locked: (people: readonly string[]) => people.some((p) => locked.has(p)),
    async forgetPerson(this: void, person: string) {
      generation++
      unlocked.delete(person)
      await cache.forgetPerson(person)
    },
    async request(
      this: void,
      action: string,
      body?: Body,
      wait?: Wait,
      fresh = false,
    ) {
      if (action === 'conta') return personal(body)
      if (
        action === 'assistida' &&
        typeof body?.film === 'string' &&
        Array.isArray(body.viewers)
      ) {
        const done = await request(action, body)
        const film = body.film
        const viewers = body.viewers as readonly { person: string }[]
        await Promise.all(
          viewers.map(async ({ person }) => {
            await cache.forgetTitle(person, film)
            await cache.forgetToWatch(person)
          }),
        )
        return done
      }
      // Her note, Quero ver and Nunca mais change the title page too: without
      // this it came back as it was until its next reading (#2884).
      if (
        action === 'acao' &&
        typeof body?.person === 'string' &&
        typeof body.film === 'string'
      ) {
        const done = await request(action, body)
        await cache.forgetTitle(body.person, body.film)
        await cache.forgetToWatch(body.person)
        return done
      }
      if (typeof body?.person === 'string' && changesToWatch(action, body)) {
        const done = await request(action, body)
        await cache.forgetToWatch(body.person)
        return done
      }
      if (
        action === 'administrar' ||
        (action === 'meu-perfil' &&
          (body?.action === 'playback' || body?.action === 'titleNames'))
      ) {
        const result = await request(action, body)
        if (
          body?.action === 'titleNames' &&
          typeof body.person === 'string' &&
          result instanceof Object &&
          'saved' in result &&
          result.saved
        ) {
          generation++
          await cache.forgetPerson(body.person)
        }
        if (
          body?.action === 'playback' &&
          typeof body.person === 'string' &&
          result instanceof Object &&
          'saved' in result &&
          result.saved &&
          'playback' in result
        ) {
          const hide = !!(result.playback as { hideSpoilers?: boolean })
            .hideSpoilers
          if (protectedProfiles.has(body.person) !== hide) {
            generation++
            if (hide) protectedProfiles.add(body.person)
            else protectedProfiles.delete(body.person)
            await cache.forgetPerson(body.person)
          }
        }
        if (
          result instanceof Object &&
          'signedOut' in result &&
          result.signedOut
        )
          await reset()
        return result
      }
      if (action === 'sair') {
        await reset()
        return request(action, body)
      }
      if (action === 'perfis') {
        const read = profiles(body)
        // Its failure is the reader's; who waits only needs it over.
        reading = read.catch(() => undefined)
        return read
      }
      // Opening the Downloads makes them due on the device too.
      if (action === 'downloads' && (!body || 'kept' in body))
        locked = new Set(withPin)
      if (action === 'desbloquear') {
        // The answer of a reading that began before this PIN says "locked", and
        // the device drops the PIN on it (`FinderStore.rememberLocks`).
        await reading
        const done = await request(action, body)
        locked.delete(String(body?.person))
        return done
      }
      const people = readers(body)
      if (
        !people.length ||
        !people.every((p) => typeof p === 'string' && unlocked.has(p))
      )
        return request(action, body, wait)
      const version = generation
      try {
        const result = await cache.request(action, body, wait, fresh)
        if (version !== generation) throw new Error('Profile changed')
        return result
      } catch (error) {
        if (codeOf(error) === 'pair') await reset()
        throw error
      }
    },
  }
}
