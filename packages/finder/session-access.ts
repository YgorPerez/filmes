import type { finderClient, PhonePlayback } from './client.ts'
import type { PersonalClient, SessionListed } from './personal.ts'
import type {
  BillboardChange,
  RequestChange,
  SharedAction,
  SessionView,
  SessionVote,
  SharedVote,
} from './session-view.ts'

// Who acts in a Sessão on this device (#2172, map #2146): a phone signed in
// with her own Conta acts as herself, through the Entrada pessoal (the web's
// rules: she votes for herself, and confirms Hoje é este as a Dono among the
// Presentes); a TV, or a phone with only the Casa, acts as the Casa for the
// profile chosen on it. Both read the same Sessão view model (ADR 0017).

export function afterFilm(
  playback: PhonePlayback | undefined,
  person: string,
  film: string,
) {
  return (
    !!playback?.completed &&
    !playback.episodeId &&
    playback.person === person &&
    playback.film === film
  )
}

type FinderClient = ReturnType<typeof finderClient>

export type Report = { person: string; level: 'liked' | 'neutral' | 'disliked' }
type Submission = { film: string; rating: number; reports: Report[] }
export type SessionResponse = {
  name: string
  film: string
  title: string
  rating: number | null
  others: { person: string; name: string }[]
  reports: Report[]
}

function responses(send: (body: object) => Promise<unknown>) {
  return {
    async response(session: string) {
      const result = (await send({ session })) as SessionResponse
      if (!result?.film) throw new Error('Missing session film')
      return result
    },
    async tell(session: string, data: Submission) {
      await send({ session, ...data })
    },
  }
}

export type SessionAccess = ReturnType<typeof responses> & {
  /** She acts as her own Conta. */
  personal: boolean
  /** Recent Sessões, with open ones first. */
  sessions: () => Promise<SessionListed[]>
  /** The view, or null while it is still `revision`. */
  read: (
    id: string,
    revision?: string,
    shared?: boolean,
  ) => Promise<SessionView | null>
  edit: (change: BillboardChange | RequestChange) => Promise<void>
  vote: (session: string, film: string, vote: SessionVote) => Promise<void>
  sharedVote?: (
    session: string,
    person: string,
    film: string,
    vote: SharedVote,
    shared?: SharedAction,
  ) => Promise<void>
  confirmTonight: (session: string, film: string) => Promise<void>
  /** What Pedir filme offers. */
  guide: FinderClient['guide']
  lookup: FinderClient['options']
  search: FinderClient['search']
  /** Asks again as Sessão `session` was asked; the new one's id. */
  again: (session: string) => Promise<string>
  /** Pedir filme: the Presentes and her words; the new Sessão's id. It
   * throws the refusal's code as the message (`askRefusal`). */
  ask: (
    attendees: string[],
    words?: string,
    guide?: Record<string, string[]>,
  ) => Promise<string>
}

/** The session screen follows the turn even when another device starts it.
 * Profile reads stay private. Only a Casa screen with a shared turn opts in. */
export async function readSessionScreen(
  read: SessionAccess['read'],
  id: string,
  revision?: string,
  shared = false,
) {
  const next = await read(id, revision, shared)
  return !shared && next?.shared ? read(id, undefined, true) : next
}

export async function viewerSessions(
  account: PersonalClient,
  client: FinderClient,
  person: string,
  live?: PersonalClient,
): Promise<SessionAccess> {
  const profile = await live?.profile().catch(() => null)
  return profile?.profile.handle === person
    ? personalSessions(account, client)
    : casaSessions(client, person)
}

/** The Casa, voting for `voter`, the profile chosen here. */
export function casaSessions(
  client: FinderClient,
  voter: string,
): SessionAccess {
  return {
    personal: false,
    ...responses((body) => client.tell(voter, body)),
    guide: client.guide,
    lookup: client.options,
    search: client.search,
    sessions: client.sessions,
    read: (id, revision, shared) => client.session(id, revision, voter, shared),
    vote: (session, film, vote) => client.vote(session, voter, film, vote),
    sharedVote: client.vote,
    edit: (change) => client.editBillboard(voter, change),
    confirmTonight: client.confirmTonight,
    again: client.repeat,
    async ask(attendees, words, guide) {
      const request = words?.trim()
      const { session, refused } = await client.group(attendees, {
        ...(request && { request }),
        ...(guide && { guide }),
      })
      if (refused) throw new Error(refused)
      if (!session) throw new Error('No session opened')
      return session
    },
  }
}

/** Her Conta; the list also has the Casa's open Sessões she may not be
 * listed in yet. */
export function personalSessions(
  account: PersonalClient,
  client: FinderClient,
): SessionAccess {
  return {
    personal: true,
    ...responses((body) => account.sessionAct('sessao-contar', body)),
    guide: client.guide,
    lookup: client.options,
    search: client.search,
    async sessions() {
      const [hers, casa] = await Promise.all([
        account.sessions(),
        client.sessions().catch(() => []),
      ])
      const ids = new Set(hers.map((s) => s.id))
      return [...hers, ...casa.filter((s) => !ids.has(s.id))]
    },
    read: account.session,
    async edit(change) {
      await account.sessionAct('sessao-editar', change)
    },
    async vote(session, film, vote) {
      await account.sessionAct('sessao-votar', { session, film, vote })
    },
    async confirmTonight(session, film) {
      await account.sessionAct('sessao-hoje', { session, film })
    },
    async again(session) {
      const { id } = await account.sessionAct('sessao-pedir', {
        repeat: session,
      })
      if (!id) throw new Error('No session opened')
      return id
    },
    async ask(attendees, words, guide) {
      const request = words?.trim()
      const { id } = await account.sessionAct('sessao-pedir', {
        attendees,
        ...(request && { request }),
        ...(guide && { guide }),
      })
      if (!id) throw new Error('No session opened')
      return id
    },
  }
}

/** "Sessão de 18/12": a Sessão in the list, by the day it was opened. */
export function sessionDay({ id, date }: SessionListed) {
  const [, month, day] = /^\d{4}-(\d{2})-(\d{2})/.exec(date) ?? []
  return month && day ? `Sessão de ${day}/${month}` : `Sessão ${id}`
}

/** What Pedir filme still needs, or null when it can ask: the Casa opens a
 * Sessão for two or more (ADR 0014), her Conta for one. */
export function askHint(attendees: readonly string[], personal: boolean) {
  if (attendees.length === 0) return 'Escolha quem vai ver.'
  if (!personal && attendees.length < 2) return 'Escolha duas pessoas ou mais.'
  return null
}
