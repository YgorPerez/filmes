import { useEffect, useState } from 'react'
import { INVITE_WORDS as WORDS } from '@filmes/finder/household-page'
import { useQuery } from '@tanstack/react-query'
import { askHousehold, type HouseholdInvite } from '#/content/household-share'
import { CardPage } from './card-page'
import { AppLink, Button } from './ds/button'
import { buttonClass } from './ds/button-class'
import { Alert } from './ds/notice'

// `/entrar-na-casa#<token>`, the page a Link da Casa opens (#3205): the
// Casa's name and one button. The token comes after the `#`, which no browser
// sends; the page takes it out of the address at once, keeps it in memory and
// sends it in the body of a POST.

type Refusal = 'closed' | 'busy' | 'failed'
const refusal = (status: number): Refusal =>
  status === 429
    ? 'busy'
    : status === 404 || status === 400
      ? 'closed'
      : 'failed'

/** The token the address came with, taken out of it; null until the page is
 * in the browser, empty without one. */
function useToken() {
  const [token, setToken] = useState<string | null>(null)
  useEffect(() => {
    const take = () => {
      const { hash, pathname, search } = window.location
      if (hash)
        window.history.replaceState(window.history.state, '', pathname + search)
      setToken((kept) => hash.slice(1) || (kept ?? ''))
    }
    take()
    window.addEventListener('hashchange', take)
    return () => window.removeEventListener('hashchange', take)
  }, [])
  return token
}

export function HouseholdInvitePage() {
  const token = useToken()
  const [refused, setRefused] = useState<Refusal>()
  const [busy, setBusy] = useState(false)
  // In memory only, and forgotten with the page.
  const { data, refetch } = useQuery({
    queryKey: ['convite-da-casa', token],
    queryFn: () => askHousehold('convite', { chave: token ?? '' }),
    enabled: !!token,
    retry: false,
    gcTime: 0,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  })
  const enter = async () => {
    setBusy(true)
    const asked = await askHousehold('aceitar', { chave: token ?? '' })
    if ('ok' in asked) return window.location.replace('/perfis')
    setRefused(refusal(asked.refused))
    setBusy(false)
  }
  const why =
    refused ??
    (token === ''
      ? 'closed'
      : data && 'refused' in data
        ? refusal(data.refused)
        : undefined)
  return (
    <HouseholdInviteScreen
      invite={data && 'ok' in data ? data.ok : null}
      refused={why}
      busy={busy}
      enter={() => void enter()}
      retry={() => {
        setRefused(undefined)
        void refetch()
      }}
    />
  )
}

/** The page: the Casa's name and the button, or why there is none. */
export function HouseholdInviteScreen({
  invite,
  refused,
  busy = false,
  enter,
  retry,
}: {
  /** Null while it is read. */
  invite: HouseholdInvite | null
  refused?: Refusal
  busy?: boolean
  enter: () => void
  retry: () => void
}) {
  return (
    <CardPage title="convite" busy={!invite && !refused}>
      {refused ? (
        <Closed why={refused} retry={retry} />
      ) : (
        invite && <Invite invite={invite} busy={busy} enter={enter} />
      )}
    </CardPage>
  )
}

const Title = ({ children }: { children: string }) => (
  <h1
    id="convite"
    className="text-display font-stretch-condensed text-balance wrap-anywhere"
  >
    {children}
  </h1>
)

function Invite({
  invite: { name, signedIn, leaves },
  busy,
  enter,
}: {
  invite: HouseholdInvite
  busy: boolean
  enter: () => void
}) {
  return (
    <>
      <Title>{WORDS.title(name)}</Title>
      <p>{signedIn ? WORDS.signedIn : WORDS.lead}</p>
      {leaves && <p>{WORDS.leaves}</p>}
      {signedIn ? (
        <AppLink href="/" className={buttonClass()}>
          {WORDS.home}
        </AppLink>
      ) : (
        <Button type="button" disabled={busy} onClick={enter}>
          {WORDS.enter}
        </Button>
      )}
    </>
  )
}

function Closed({ why, retry }: { why: Refusal; retry: () => void }) {
  if (why !== 'closed')
    return (
      <>
        <Title>{WORDS.enter}</Title>
        <Alert>{WORDS[why]}</Alert>
        <Button type="button" onClick={retry}>
          {WORDS.retry}
        </Button>
      </>
    )
  return (
    <>
      <Title>{WORDS.closedTitle}</Title>
      <p>{WORDS.closed}</p>
      <AppLink href="/perfis" className={buttonClass({ variant: 'secondary' })}>
        {WORDS.other}
      </AppLink>
    </>
  )
}
