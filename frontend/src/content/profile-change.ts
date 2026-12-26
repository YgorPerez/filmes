import { reportFailure } from '@filmes/finder/failure-report'
import { waitSeconds } from '@filmes/finder/pin-wait'
import type {
  ProfileChange,
  ProfileChangeError,
} from '@filmes/finder/profile-menu-words'

// Changing profile in a browser that entered with the Casa's password
// (#3674): without a PIN, her page's address; with one, `/api/casa/trocar`
// answers before the page is left.

const isRefusal = (value: unknown): value is ProfileChangeError =>
  value === 'pin' || value === 'limite'

/** The Casa's own page: its login once this browser is out of the Casa, and
 * who watches while it is in. */
const ENTRANCE = '/perfis'

const failed = (code: string, answer: ProfileChange = { error: 'falha' }) => {
  reportFailure({ operation: 'action', code })
  return answer
}

/** Where the profile opened, or why it did not. */
async function askChange(person: string, pin: string): Promise<ProfileChange> {
  let response: Response
  try {
    response = await fetch('/api/casa/trocar', {
      method: 'POST',
      body: new URLSearchParams({ pessoa: person, pin }),
    })
  } catch {
    // Nobody answered.
    return failed('network_error')
  }
  const { ok, status } = response
  if (status >= 500) return failed('server_error')
  // A refusal may come with no body, or with one of a proxy on the way: its
  // status says enough.
  const answer = (await response.json().catch(() => ({}))) as {
    href?: string
    error?: unknown
    wait?: unknown
  }
  if (ok) return answer.href ? { href: answer.href } : failed('server_error')
  if (isRefusal(answer.error))
    return { error: answer.error, wait: waitSeconds(answer.wait) }
  // This browser is no longer in the Casa: trying again here never works
  // (#3671).
  return failed(`refused_${status}`, { href: ENTRANCE })
}

export async function changeCasaProfile(
  { person }: { person: string },
  pin?: string,
): Promise<ProfileChange> {
  if (pin === undefined)
    return { href: `${ENTRANCE}?${new URLSearchParams({ pessoa: person })}` }
  return askChange(person, pin)
}
