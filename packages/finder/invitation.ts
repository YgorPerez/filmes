import { isOnline } from './connection.ts'
import { readPage } from './page-read.ts'
import type { SessionVote, SharedVote } from './session-view.ts'

export type LinkFilm<Card = { poster: string | null; year: number | null }> = {
  position: number
  id: string
  title: string
  new: boolean
  card: Card | null
  mine: SessionVote | null
  /** Who nominated it (#506), by name, "você" for the chosen Presente
   * (#935), and whether she is among them; absent when nobody did. */
  nomination?: { by: string[]; yours: boolean; notMoods?: string }
}

export const personalLinkHint =
  'Para contar como foi, abra seu link pessoal de Como foi.'

// The signed URL is the guest's only credential. Keep it in memory, apart
// from both the Casa and the phone's personal account.
export type Invitation = {
  path: string
  step: InvitationStep
  names: { person: string; name: string }[]
  selected?: string
  guest?: boolean
  /** A child, or someone who may be one: her "Relatar problema" takes no
   * text (#2931). */
  child?: boolean
  /** Trakt is turned off (#4193): no way to bring her Notas from it. */
  traktOff?: boolean
  films: LinkFilm[]
  version: number
  confirmed?: string
  film?: string
  rating?: number | null
  tutorial?: boolean
  questions?: {
    answered: number
    total: number
    pair: readonly { id: string; title: string }[] | null
    groups?: {
      max: number
      choices: readonly {
        id: string
        name: string
        labels: readonly string[]
      }[]
    }
  }
  results?: { id: string; title: string }[]
}
export type GuestAnswer = { film: string; vote: SharedVote }
export type GuestResponse =
  | { view: Invitation }
  /** `unopened`: the page did not come at all, and nobody said why. */
  | { error: string; expired?: boolean; unopened?: boolean }

export const steps = [
  '',
  '/votar',
  '/perguntas',
  '/indicar',
  '/importar',
] as const
export type InvitationStep = (typeof steps)[number]
export function stepOf(path: string) {
  return steps.find((step) => '/participar' + step === path.split('?')[0]) ?? ''
}

export function reactionSearch(path: string) {
  const match =
    /^\/como-foi\/([\w.-]{1,120})\/([\w-]{1,120})\/?\?chave=(\d{8}\.[\w-]{43})$/u.exec(
      path,
    )
  return match
    ? { session: match[1]!, person: match[2]!, chave: match[3]! }
    : null
}

const pages = new Set(steps.map((step) => '/participar' + step))

export function invitationPath(value: string) {
  if (reactionSearch(value)) return value
  const [raw, query] = value.split('?')
  const page = raw?.replace(/\/$/, '')
  if (
    !page ||
    !pages.has(page) ||
    !query ||
    value.length > 2048 ||
    value.includes('#')
  )
    return null
  try {
    decodeURIComponent(query)
  } catch {
    return null
  }
  const params = new URLSearchParams(query)
  const session = params.get('sessao')
  const key = params.get('chave')
  if (
    !session ||
    !/^[-.\w]{1,120}$/.test(session) ||
    !key ||
    !/^[-\w]{43}$/.test(key)
  )
    return null
  const kept = new URLSearchParams({ sessao: session, chave: key })
  for (const name of ['presente', 'inicio', 'buscar', 'mudar', 'de']) {
    const item = params.get(name)
    if (item) kept.set(name, item)
  }
  return page + '?' + kept
}

export function invitationStep(
  path: string,
  step: InvitationStep,
  person?: string,
) {
  const [, query] = path.split('?')
  const params = new URLSearchParams(query)
  if (person !== undefined) params.set('presente', person)
  for (const key of ['inicio', 'buscar', 'mudar', 'de']) params.delete(key)
  return '/participar' + step + '?' + params
}

/** The guest's page a link opens: as `finder://`, or at the site's own
 * address, from the phone's camera or the scanner (#3038). */
export function readInvitation(url: string, origin: string) {
  for (const base of ['finder:/', origin])
    if (url.startsWith(base + '/'))
      return invitationPath(url.slice(base.length))
  return null
}

export function guestSession(
  send: (data: object) => Promise<GuestResponse>,
  render: (result: GuestResponse) => void,
) {
  let active = true
  let pending = false
  let path: string | undefined
  // The page a link opens is a read (#3170): it has a page's time, and is
  // asked once more when it fails. What she does there is never sent twice.
  const ask = (data: object) => {
    const post = () => send({ path, ...data })
    return path === undefined && Object.keys(data).join() === 'path'
      ? readPage(post, isOnline)
      : post()
  }
  return {
    async post(data: object) {
      if (!active || pending) return
      pending = true
      try {
        const response = await ask(data)
        if (!active) return
        if ('view' in response) path = response.view.path
        else if (response.expired) path = undefined
        render(response)
      } catch {
        if (active)
          render({
            error: 'Não deu para conectar. Tente de novo.',
            ...(path === undefined && { unopened: true }),
          })
      } finally {
        pending = false
      }
    },
    exit() {
      active = false
      path = undefined
    },
  }
}
