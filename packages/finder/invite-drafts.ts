// The answers of the invite's voting, kept on this device until she sends
// them (#5006), by the site's rules (`vote-draft.ts`). They stay in memory,
// as the device's own answer is asynchronous, and go to it at each change.
// Of the invite only the Sessão and who she is there are kept: never its
// path, whose key is the guest's credential.

import type { GuestAnswer, GuestResponse, Invitation } from './invitation.ts'
import type { SharedVote } from './session-view.ts'
import { draftKey, voteDrafts } from './vote-draft.ts'

/** Under this key of the device's own memory, beside the size of Explorar's
 * posters. */
export const DRAFTS_KEY = 'finder:convite-votos'
/** The drafts a device keeps, the last written ones: a Sessão she never sent
 * leaves nothing else to delete its own. */
export const MOST_DRAFTS = 20

/** The answers the invite's server takes. */
const ANSWERS: ReadonlySet<SharedVote> = new Set<SharedVote>([
  'want',
  'willing',
  'no',
  'love',
  'like',
  'dislike',
  'hate',
  'love-want',
  'love-willing',
])

type Memory = {
  read: () => Promise<unknown>
  write: (memory: { drafts: [string, string][] }) => Promise<unknown>
  /** Says why the device did not read or keep them. She votes on. */
  failed: (error: unknown) => void
}
type Send = (data: object) => Promise<GuestResponse>
type Voting = Pick<Invitation, 'path' | 'films'>

/** Whose draft the page `path` has; none until she says who she is. */
function keyOf(path: string) {
  const query = new URLSearchParams(path.split('?')[1])
  const session = query.get('sessao')
  const person = query.get('presente')
  const revote = ['1', 'true'].includes(query.get('mudar') ?? '')
  return session && person ? draftKey(session, person, revote) : null
}

/** What the device kept, as `write` left it. */
function draftsIn(memory: unknown): [string, string][] {
  const { drafts } = (memory ?? {}) as { drafts?: unknown }
  if (!Array.isArray(drafts)) return []
  return drafts.filter(
    (draft): draft is [string, string] =>
      Array.isArray(draft) &&
      draft.length === 2 &&
      draft.every((part) => typeof part === 'string'),
  )
}

/** Her answers in the order the server dealt the titles, which it asks. */
export const deckAnswers = (
  films: readonly { id: string }[],
  answers: readonly GuestAnswer[],
) => films.flatMap(({ id }) => answers.find(({ film }) => film === id) ?? [])

export function inviteDrafts({ read, write, failed }: Memory) {
  /** By key, the last written at the end; null is one taken away before the
   * device said what it had. */
  let kept = new Map<string, string | null>()
  /** `kept` has what the device had: before that, writing would erase it. */
  let whole = false
  let reading: Promise<void> | undefined

  function save() {
    if (!whole) return
    const drafts = [...kept]
      .filter((draft): draft is [string, string] => draft[1] !== null)
      .slice(-MOST_DRAFTS)
    kept = new Map(drafts)
    void write({ drafts }).catch(failed)
  }
  function put(key: string, text: string | null) {
    kept.delete(key)
    kept.set(key, text)
    save()
  }
  const rules = voteDrafts<SharedVote>({
    answers: ANSWERS,
    open: () => ({
      getItem: (key) => kept.get(key) ?? null,
      setItem: put,
      removeItem: (key) => {
        if (!whole || kept.has(key)) put(key, null)
      },
    }),
  })

  /** Reads what the device has, once; after a failure, asks again. */
  async function ready() {
    if (whole) return
    reading ??= read()
      .then((memory) => {
        if (whole) return
        const newer = [...kept]
        kept = new Map(draftsIn(memory))
        whole = true
        for (const [key, text] of newer) put(key, text)
      })
      .catch(failed)
      .finally(() => {
        reading = undefined
      })
    await reading
  }
  function clear({ path }: Pick<Voting, 'path'>) {
    const key = keyOf(path)
    if (key) rules.clear(key)
  }
  function forget() {
    kept = new Map()
    whole = true
    save()
  }

  return {
    ready,
    /** The titles of the voting as she finds them: the ones she answered, in
     * the order she did, and then the ones to come. */
    open({ path, films }: Voting) {
      const key = keyOf(path)
      if (!key) return { films, answers: [] as GuestAnswer[] }
      const byId = new Map(films.map((film) => [film.id, film]))
      const draft = rules.read(key, [...byId.keys()])
      return {
        films: draft.films.flatMap((id) => byId.get(id) ?? []),
        answers: draft.votes.map((vote, at) => ({
          film: draft.films[at]!,
          vote,
        })),
      }
    },
    /** Keeps her `answers` to the first of `films`. */
    keep(
      { path }: Pick<Voting, 'path'>,
      films: readonly { id: string }[],
      answers: readonly GuestAnswer[],
    ) {
      const key = keyOf(path)
      if (key)
        rules.write(
          key,
          films.map(({ id }) => id),
          answers.map(({ vote }) => vote),
        )
    },
    /** She starts over. */
    clear,
    /** `send`, with the page only once the device said what it kept, and her
     * draft gone once the server took her answers. */
    sending:
      (send: Send): Send =>
      async (data) => {
        const [response] = await Promise.all([send(data), ready()])
        const { action, path } = data as { action?: string; path?: string }
        if (action === 'vote' && path && 'view' in response) clear({ path })
        return response
      },
    /** This device moves to another Casa. */
    forget,
    /** `request`, taking every draft away when she leaves this device or her
     * Conta on it: whoever comes next finds no one's answers. */
    leaving:
      <Body extends { op?: unknown }, More extends unknown[]>(
        request: (
          action: string,
          body?: Body,
          ...more: More
        ) => Promise<unknown>,
      ) =>
      (action: string, body?: Body, ...more: More) => {
        if (action === 'sair' || (action === 'conta' && body?.op === 'sair'))
          forget()
        return request(action, body, ...more)
      },
  }
}
export type InviteDrafts = ReturnType<typeof inviteDrafts>
