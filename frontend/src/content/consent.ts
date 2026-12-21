import { createServerFn } from '@tanstack/react-start'
import { getRequest, setResponseHeader } from '@tanstack/react-start/server'

// The sign-up step (#2534): what `/aceite` shows the Conta of this request,
// read on the server. The imports are inside the handler, so the browser
// bundle never sees the engine.

export type ConsentStepPage = {
  readonly name: string
  readonly missing: readonly ('adult' | 'terms')[]
  /** The version of the Termos the form accepts. */
  readonly terms: number
}

/** The step her session still has to give, or null: no session, or the
 * step is given. */
export const readConsentStep = createServerFn({ method: 'GET' }).handler(
  async (): Promise<ConsentStepPage | null> => {
    const [{ currentConsent }, { TERMS_VERSION }] = await Promise.all([
      import('#/platform/owners'),
      import('@filmes/engine'),
    ])
    setResponseHeader('Cache-Control', 'private, no-store')
    const consent = await currentConsent(getRequest())
    return consent
      ? { name: consent.name, missing: consent.missing, terms: TERMS_VERSION }
      : null
  },
)
