// The Link de reivindicação's addresses and queries (#521): the keeper's
// page under the Pessoa's, the public page the link opens, and the Google
// login that claims. Client-safe.

import { MY_TASTE } from './paths'

export const CLAIM_PATH = '/reivindicar'

/** Where a claim lands: Meu gosto, with `reivindicada=1`, which invites
 * her to bring her Letterboxd or Trakt (#1295). */
export const CLAIMED_HOME = `${MY_TASTE}?reivindicada=1`

/** Meu gosto's search: whether she just claimed her Pessoa. */
export const claimedSearch = (search: Record<string, unknown>) => ({
  reivindicada:
    search.reivindicada === 1 || search.reivindicada === '1'
      ? (1 as const)
      : undefined,
})

/** A key as the app issues it: the engine's token, a dot, the HMAC. */
const KEY = /^[\w-]{43}\.[\w-]{43}$/u

const key = (value: unknown) =>
  typeof value === 'string' && KEY.test(value) ? value : undefined

/** The keeper's page of a Pessoa, with what the last form did. */
export const claimKeeperPath = (
  person: string,
  query: Record<string, string> = {},
) => {
  const search = new URLSearchParams(query).toString()
  return `/pessoas/${encodeURIComponent(person)}/entregar${search ? `?${search}` : ''}`
}

/** Where the keeper's form posts. */
export const claimKeeperActionPath = (person: string) =>
  `/pessoas/${encodeURIComponent(person)}/reivindicacao`

/** The Google login that claims with the key. */
export const claimLoginPath = (chave: string) =>
  `/auth/google?reivindicar=${chave}`

/** The public page's address, for a refusal after the login. */
export const claimPagePath = (chave: string, refusal?: ClaimRefusal) =>
  `${CLAIM_PATH}?chave=${chave}${refusal ? `&recusa=${refusal}` : ''}`

const CLAIM_KEEPER_NOTICES = ['criado', 'revogado'] as const
export type ClaimKeeperNotice = (typeof CLAIM_KEEPER_NOTICES)[number]

/** `dono`: she already enters with her own account. */
const CLAIM_KEEPER_REFUSALS = [
  'pedido',
  'dono',
  'falha',
  'indisponivel',
] as const
export type ClaimKeeperRefusal = (typeof CLAIM_KEEPER_REFUSALS)[number]

const oneOf =
  <T extends string>(list: readonly T[]) =>
  (value: unknown): T | undefined =>
    (list as readonly unknown[]).includes(value) ? (value as T) : undefined

export const claimKeeperSearch = (search: Record<string, unknown>) => ({
  feito: oneOf(CLAIM_KEEPER_NOTICES)(search.feito),
  erro: oneOf(CLAIM_KEEPER_REFUSALS)(search.erro),
  // The new link's key, shown once.
  chave: key(search.chave),
})

/** Why the login did not claim: the engine's reasons, in the page's
 * words. `notas`: her own Pessoa has Notas; `email`: another Pessoa has
 * the Google e-mail. */
const CLAIM_REFUSALS = ['notas', 'email'] as const
export type ClaimRefusal = (typeof CLAIM_REFUSALS)[number]

export const claimSearch = (search: Record<string, unknown>) => ({
  chave: key(search.chave),
  recusa: oneOf(CLAIM_REFUSALS)(search.recusa),
})

/** Whether a value is a key the app could have issued. */
export const isClaimKey = (value: unknown): value is string =>
  key(value) !== undefined
