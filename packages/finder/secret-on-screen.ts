import { useEffect } from 'react'

// Whether the screen shows the Casa's password or its link (#3206), or the
// field of her password at a service (#4231): "Relatar
// problema" then sends no picture of it, and the native side
// (`SecretScreen.kt`) keeps it out of the ones Android takes.

type Secret = 'password' | 'link'
type Shown = Readonly<Record<Secret, boolean>>

const shown = new Map<object, Secret>()
let tell: ((secrets: Shown) => void) | undefined

export const secretShown = () => shown.size > 0

function told() {
  const kinds = [...shown.values()]
  tell?.({ password: kinds.includes('password'), link: kinds.includes('link') })
}

/** Puts `secret` on the screen, until what it gives back is called. */
export function showSecret(secret: Secret) {
  const one = {}
  shown.set(one, secret)
  told()
  return () => {
    shown.delete(one)
    told()
  }
}

/** Hears what is on the screen now, and each change. */
export function tellSecrets(next: (secrets: Shown) => void) {
  tell = next
  told()
  return () => {
    if (tell === next) tell = undefined
  }
}

export function useSecretOnScreen(secret: Secret | null) {
  useEffect(() => (secret ? showSecret(secret) : undefined), [secret])
}
