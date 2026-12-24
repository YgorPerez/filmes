import { createServerFn } from '@tanstack/react-start'
import { getRequest, setResponseHeader } from '@tanstack/react-start/server'

// What `/confirmar` shows (#3203): what this request's session asked and waits for Google again, read on the server. The
// import is inside the handler, so the browser bundle never sees the engine.

/** What is about to happen, with the names the page says. */
export type AskedDeed =
  | { readonly kind: 'account' }
  | { readonly kind: 'grant'; readonly name: string; readonly email: string }
  | {
      readonly kind: 'dropKeeper'
      readonly name: string
      readonly keeper: string
    }
  | {
      readonly kind: 'person' | 'household' | 'revoke' | 'link' | 'revokeLink'
      readonly name: string
    }

export type GoogleWaitPage = {
  /** Names what waits, for the page's form. */
  readonly id: string
  /** The Conta's own Pessoa: who has to be on Google. */
  readonly person: string
  readonly name: string
  readonly deed: AskedDeed
  /** Where Cancelar goes. */
  readonly back: string
}

/** What waits, and whether anyone is signed in. */
export const readGoogleWait = createServerFn({ method: 'GET' }).handler(
  async (): Promise<{ signedIn: boolean; waiting: GoogleWaitPage | null }> => {
    setResponseHeader('Cache-Control', 'private, no-store')
    // Another site must not draw the page and lead her to its button.
    setResponseHeader('X-Frame-Options', 'DENY')
    setResponseHeader('Content-Security-Policy', "frame-ancestors 'none'")
    const { currentRightsHolder } = await import('#/platform/owners')
    if (!(await currentRightsHolder(getRequest())))
      return { signedIn: false, waiting: null }
    const { appGoogleWait } = await import('#/platform/google-wait')
    return { signedIn: true, waiting: await appGoogleWait(getRequest()) }
  },
)
