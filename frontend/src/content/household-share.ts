import { siteFetch } from '@filmes/finder/web-profile'

// Entrar na Casa (#3205): what the site asks of `/api/casa/<action>` for the
// Casa's password and its link. No cache keeps the answers: the page holds
// them while they are on screen.

const HOUSEHOLD_SHARE_ACTIONS = [
  'senha',
  'compartilhar',
  'cancelar',
  'convite',
  'aceitar',
] as const
export type HouseholdShareAction = (typeof HOUSEHOLD_SHARE_ACTIONS)[number]

export const isHouseholdShareAction = (
  action: string,
): action is HouseholdShareAction =>
  HOUSEHOLD_SHARE_ACTIONS.some((known) => known === action)

/** The password as it was typed, with the identifier when it is known. */
export type HouseholdPassword = { identifier?: string; password: string }

export type HouseholdLinkShown = {
  url: string
  /** "27 nov 2026", the day it stops. */
  until: string
  /** The address as a QR, an SVG. */
  qr: string
}

/** Who opened the link: the Casa's name, whether the browser is signed in to
 * a Conta, and whether entering takes it out of another Casa. */
export type HouseholdInvite = {
  name: string
  signedIn: boolean
  leaves: boolean
}

type ByOwner = { casa: string }
type ByLink = { chave: string }
type Asked = {
  senha: { body: ByOwner; answer: HouseholdPassword }
  compartilhar: { body: ByOwner; answer: HouseholdLinkShown }
  cancelar: { body: ByOwner; answer: object }
  convite: { body: ByLink; answer: HouseholdInvite }
  aceitar: { body: ByLink; answer: object }
}

/** The answer, or the status of its refusal; 0 with no answer. */
export async function askHousehold<A extends HouseholdShareAction>(
  action: A,
  body: Asked[A]['body'],
): Promise<{ ok: Asked[A]['answer'] } | { refused: number }> {
  try {
    const response = await siteFetch(`/api/casa/${action}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
    return response.ok
      ? { ok: (await response.json()) as Asked[A]['answer'] }
      : { refused: response.status }
  } catch {
    return { refused: 0 }
  }
}
