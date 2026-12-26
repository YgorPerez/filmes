import { useEffect, useState } from 'react'
import {
  inviteRefusal,
  type InviteRefusal,
} from '@filmes/finder/household-link-flow'
import { householdIntent } from '@filmes/finder/handoff'
import { readFailed } from '@filmes/finder/failure-report'
import { INVITE_WORDS as WORDS } from '@filmes/finder/household-page'
import { deadline, PAGE_LIMIT_MS } from '@filmes/finder/page-read'
import { OPENING } from '@filmes/finder/page-shape'
import { useQuery } from '@tanstack/react-query'
import { askHousehold, type HouseholdInvite } from '#/content/household-share'
import { CardPage } from './card-page'
import { AppLink, Button } from './ds/button'
import { buttonClass } from './ds/button-class'
import { Alert } from './ds/notice'
import { ApkLink, useStableApk } from './finder-apk'
import { ShadcnSkeleton } from './shadcn/skeleton'

// `/entrar-na-casa#<token>`, the page a Link da Casa opens (#3205): the
// Casa's name and one button. The token comes after the `#`, which no browser
// sends; the page takes it out of the address at once, keeps it in memory and
// sends it in the body of a POST.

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
  const [refused, setRefused] = useState<InviteRefusal>()
  const [busy, setBusy] = useState(false)
  // In memory only, and forgotten with the page.
  const { data, isError, refetch } = useQuery({
    queryKey: ['convite-da-casa', token],
    queryFn: () =>
      deadline(
        askHousehold('convite', { chave: token ?? '' }),
        PAGE_LIMIT_MS,
      ).catch(readFailed),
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
    setRefused(inviteRefusal(asked.refused))
    setBusy(false)
  }
  const why =
    refused ??
    (token === ''
      ? 'closed'
      : data && 'refused' in data
        ? inviteRefusal(data.refused)
        : isError && !data
          ? 'failed'
          : undefined)
  return (
    <HouseholdInviteScreen
      invite={data && 'ok' in data ? data.ok : null}
      refused={why}
      busy={busy}
      app={token ? householdIntent(token) : null}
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
  app = null,
  enter,
  retry,
}: {
  /** Null while it is read. */
  invite: HouseholdInvite | null
  refused?: InviteRefusal
  busy?: boolean
  /** Opens the link in the app, on an Android phone (#3206). */
  app?: string | null
  enter: () => void
  retry: () => void
}) {
  return (
    <CardPage title="convite" busy={!invite && !refused}>
      {refused ? (
        <Closed why={refused} retry={retry} />
      ) : invite ? (
        <>
          <Invite invite={invite} busy={busy} enter={enter} />
          {app && <InApp href={app} />}
        </>
      ) : (
        <Opening />
      )}
    </CardPage>
  )
}

/** The card's shapes while the link is read. */
const Opening = () => (
  <>
    <p role="status" className="sr-only">
      {OPENING}
    </p>
    <ShadcnSkeleton className="h-16" />
    <ShadcnSkeleton className="h-12" />
    <ShadcnSkeleton shape="md" className="h-11" />
  </>
)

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

/** The link in the app, now or once it is installed: the page keeps it
 * meanwhile. */
function InApp({ href }: { href: string }) {
  const { data: ready } = useStableApk()
  return (
    <div className="flex flex-col gap-2 border-t border-line pt-4">
      <p>{WORDS.installed}</p>
      <div className="flex flex-wrap gap-2">
        <a href={href} className={buttonClass({ variant: 'secondary' })}>
          {WORDS.openApp}
        </a>
        {ready && (
          <ApkLink className={buttonClass({ variant: 'quiet' })}>
            {WORDS.install}
          </ApkLink>
        )}
      </div>
      {ready && <p className="text-caption text-fg-2">{WORDS.afterInstall}</p>}
    </div>
  )
}

function Closed({ why, retry }: { why: InviteRefusal; retry: () => void }) {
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
