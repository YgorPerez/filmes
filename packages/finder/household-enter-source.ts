import type { AccessStatus } from './administration'

// Entrar na Casa as her own Conta asks for it on the phone (#3206): the
// native side lets it out only while the profile in use is hers. Nothing here
// is kept: `request` is the one no page cache sees.

export type HouseholdPassword = { identifier?: string; password: string }
/** The Link da Casa as a device draws it: its address, the day it stops and
 * its QR, a picture. */
export type DrawnLink = { url: string; until: string; qr: string }

export type EnterSource = {
  access: () => Promise<AccessStatus | null>
  password: () => Promise<HouseholdPassword>
  share: () => Promise<DrawnLink>
  cancel: () => Promise<void>
  copy: (text: string) => Promise<void>
}

type Request = (
  action: string,
  body: Record<string, unknown>,
) => Promise<unknown>

export function enterSource(
  request: Request,
  casa: string,
  person: string,
): EnterSource {
  /** Its answer; a refusal says nothing more, and neither does the error. */
  async function ask<Answer>(acao: string) {
    const body = { op: 'casa', acao, casa, person }
    const answer = (await request('conta', body)) as object
    if ('refused' in answer) throw new Error('Casa access refused')
    return answer as Answer
  }
  return {
    access: async () =>
      (await ask<{ access: AccessStatus | null }>('estado')).access,
    password: () => ask('senha'),
    share: () => ask('compartilhar'),
    cancel: async () => void (await ask('cancelar')),
    copy: async (text) => void (await request('copiar', { text })),
  }
}
