import type { FailureCode } from '@filmes/engine/failure-codes'
import { reportFailure } from '@filmes/finder/failure-report'
import { waitSeconds } from '@filmes/finder/pin-wait'
import type {
  ProfileChange,
  ProfileChangeError,
} from '@filmes/finder/profile-menu-words'

// Changing profile in the browser: one that entered with the Casa's password
// (#3674) goes to her page's address without a PIN, and asks
// `/api/casa/trocar` with one; one signed in with a Conta (#3678) always asks
// `/auth/perfil`. The answer comes before the page is left.

/** What a refusal says of the PIN. */
const REFUSALS: Readonly<Record<string, ProfileChangeError>> = {
  pin: 'pin',
  limite: 'limite',
  busy: 'limite',
}

/** The Casa's own page: its login once this browser is out of the Casa, and
 * who watches while it is in. */
const ENTRANCE = '/perfis'

const failed = (
  code: FailureCode<'action'>,
  answer: ProfileChange = { error: 'falha' },
) => {
  reportFailure({ operation: 'action', code })
  return answer
}

/** Where the profile opened, or why it did not. `refused` answers a refusal
 * that says nothing of the PIN. */
async function askChange(
  url: string,
  form: Record<string, string>,
  {
    opened,
    refused,
  }: {
    opened: (answer: { href?: string }) => string | undefined
    refused: (status: number) => ProfileChange | undefined
  },
): Promise<ProfileChange> {
  let response: Response
  try {
    response = await fetch(url, {
      method: 'POST',
      body: new URLSearchParams(form),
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
  if (ok) {
    const href = opened(answer)
    return href ? { href } : failed('server_error')
  }
  const error = REFUSALS[String(answer.error)]
  if (error) return { error, wait: waitSeconds(answer.wait) }
  return failed(`refused_${status}`, refused(status))
}

export async function changeCasaProfile(
  { person }: { person: string },
  pin?: string,
): Promise<ProfileChange> {
  if (pin === undefined)
    return { href: `${ENTRANCE}?${new URLSearchParams({ pessoa: person })}` }
  return askChange(
    '/api/casa/trocar',
    { pessoa: person, pin },
    {
      opened: ({ href }) => href,
      // This browser is no longer in the Casa: trying again here never works
      // (#3671).
      refused: () => ({ href: ENTRANCE }),
    },
  )
}

/** The change of a browser signed in with a Conta, to a face in the Casa it is
 * offered in. `own`: where who signed in goes on; anyone else starts at
 * Início. */
export const changeSiteProfile =
  (own = '/') =>
  (
    face: { person: string; household?: string; own?: boolean },
    pin?: string,
  ): Promise<ProfileChange> =>
    askChange(
      '/auth/perfil',
      {
        pessoa: face.person,
        ...(face.household && { casa: face.household }),
        ...(pin !== undefined && { pin }),
      },
      {
        opened: () => (face.own ? own : '/'),
        // The login ended.
        refused: (status) => (status === 401 ? { href: '/entrar' } : undefined),
      },
    )
