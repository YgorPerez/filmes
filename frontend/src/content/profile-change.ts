import { reportFailure } from '@filmes/finder/failure-report'
import type {
  ProfileChange,
  ProfileChangeError,
} from '@filmes/finder/profile-menu-words'

// Changing profile in a browser that entered with the Casa's password
// (#3674): without a PIN, her page's address; with one, `/api/casa/trocar`
// answers before the page is left.

const isRefusal = (value: unknown): value is ProfileChangeError =>
  value === 'pin' || value === 'limite'

/** The address of what opened, the word of a refusal, or why there was
 * neither. */
async function askChange(person: string, pin: string) {
  try {
    const response = await fetch('/api/casa/trocar', {
      method: 'POST',
      body: new URLSearchParams({ pessoa: person, pin }),
    })
    if (response.ok) return (await response.json()) as { href: string }
    if (response.status >= 500) return { failed: 'server_error' }
    const { error } = (await response.json()) as { error?: unknown }
    return isRefusal(error)
      ? { error }
      : { failed: `refused_${response.status}` }
  } catch {
    // Nobody answered, or not with what this page reads.
    return { failed: 'network_error' }
  }
}

export async function changeCasaProfile(
  { person }: { person: string },
  pin?: string,
): Promise<ProfileChange> {
  if (pin === undefined)
    return { href: `/perfis?${new URLSearchParams({ pessoa: person })}` }
  const answer = await askChange(person, pin)
  if (!('failed' in answer)) return answer
  reportFailure({ operation: 'action', code: answer.failed })
  return { error: 'falha' }
}
