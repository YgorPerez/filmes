import type { SessionCard, SharedVote } from './session-view.ts'

// The signed URL is the guest's only credential. Keep it in memory, apart
// from both the Casa and the phone's personal account.
export type Invitation = {
  path: string
  step: string
  names: { person: string; name: string }[]
  selected?: string
  guest?: boolean
  films: SessionCard[]
  version: number
  confirmed?: string
  film?: string
  saved?: boolean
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
  | { error: string; expired?: boolean }

const pages = new Set([
  '/participar',
  '/participar/votar',
  '/participar/perguntas',
  '/participar/indicar',
  '/participar/importar',
])

export function invitationPath(value: string) {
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

export function invitationStep(path: string, step: string, person?: string) {
  const [, query] = path.split('?')
  const params = new URLSearchParams(query)
  if (person !== undefined) params.set('presente', person)
  for (const key of ['inicio', 'buscar', 'mudar', 'de']) params.delete(key)
  return '/participar' + step + '?' + params
}

export function readInvitation(url: string) {
  return url.startsWith('finder://participar')
    ? invitationPath(url.slice('finder:/'.length))
    : null
}

export function guestSession(
  send: (data: object) => Promise<GuestResponse>,
  render: (result: GuestResponse) => void,
) {
  let active = true
  let pending = false
  let path: string | undefined
  return {
    async post(data: object) {
      if (!active || pending) return
      pending = true
      try {
        const response = await send({ path, ...data })
        if (!active) return
        if ('view' in response) path = response.view.path
        else if (response.expired) path = undefined
        render(response)
      } catch {
        if (active) render({ error: 'Não deu para conectar. Tente de novo.' })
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
