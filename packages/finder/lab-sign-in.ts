// The lab app (#5892) opens signed in: it enters the invented Casa of
// `frontend/e2e/finder-lab.ts` by the same request as "Entrar com senha". Only
// a build with `EXPO_PUBLIC_FINDER_LAB` uses it, and that one reaches no site
// but the lab server's.

/** The login of the invented Casa. It opens nothing on the real site. */
export const LAB_LOGIN = { identifier: 'casa-lab', password: 'finder-lab' }

type Call = (action: string, body: string | null) => Promise<string>

/** Where `pair` does not say that the Casa refused this device: her own Conta,
 * and the ways in themselves. */
const NOT_THE_CASA = new Set(['conta', 'entrar', 'codigo', 'token'])

const refused = (error: unknown) =>
  error instanceof Object && 'code' in error && error.code === 'pair'

/** `call`, which enters the lab Casa when it refuses this device, and asks
 * again: on the first opening, and when the lab server started again. */
export function labSignIn(call: Call): Call {
  let entering: Promise<string> | undefined
  return async (action, body) => {
    const before = entering
    try {
      return await call(action, body)
    } catch (error) {
      if (NOT_THE_CASA.has(action) || !refused(error)) throw error
      // Another read may have entered meanwhile. The site gives this device one
      // access at a time, so entering again would refuse that read.
      if (entering === before)
        entering = call('entrar', JSON.stringify(LAB_LOGIN))
      await entering
      return call(action, body)
    }
  }
}
