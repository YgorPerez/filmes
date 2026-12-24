import {
  FRIEND_INVITE,
  inviteKeyOf,
  type FriendInviteView,
} from '@filmes/finder/friend-invite'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useLocation, useNavigate, useRouter } from '@tanstack/react-router'
import { lazy, Suspense, useState } from 'react'
import {
  acceptOpenedInvite,
  cancelFriendInvite,
  makeFriendInvite,
  readFriendInvite,
  readInviter,
} from '#/content/friend-invite'
import { signInPath } from '#/content/paths'
import { Button } from './ds/button'
import { Alert, Notice } from './ds/notice'
import { Input } from './shadcn/input'
import { InviteSheet } from './profile'
import { shareOrCopy, type Shared } from './share'

// The Convite de amizade (#3201, spec #3166, D27). On Adicionar: "Mandar meu convite" and "Mostrar meu QR", the day it
// works until and the way to cancel it; a closed Perfil is asked to open, and what she asked for goes on. On a Perfil:
// the sheet a link with the code after the `#` opens over it, with who invites and Aceitar. Opening it changes nothing.

const QrDialog = lazy(async () => ({
  default: (await import('./session-qr-dialog')).QrDialog,
}))

/** Where her invite is read and changed: the site, or a story's memory. */
export type InviteSource = {
  read: () => Promise<FriendInviteView>
  make: (open: boolean) => Promise<FriendInviteView>
  cancel: () => Promise<void>
}

const SITE: InviteSource = {
  read: () => readFriendInvite(),
  make: (open) => makeFriendInvite({ data: { open } }),
  cancel: () => cancelFriendInvite(),
}

type Goal = 'send' | 'qr'

const INVITE_KEY = ['friend-invite']

/** Her invite and what each button does with it. */
function useInvite(source: InviteSource) {
  const client = useQueryClient()
  const { data, isError } = useQuery({
    queryKey: INVITE_KEY,
    queryFn: source.read,
  })
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState<Shared | 'failed' | 'cancelled'>('ready')
  /** What waits for her to open her Perfil. */
  const [asked, setAsked] = useState<Goal | null>(null)
  const [qr, setQr] = useState(false)
  async function run(work: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setSaid('ready')
    try {
      await work()
    } catch {
      setSaid('failed')
    }
    setBusy(false)
  }
  const want = (goal: Goal, open = false) =>
    run(async () => {
      const ready = data?.profile === 'open' && data.live !== null
      const view = ready ? data : await source.make(open)
      client.setQueryData(INVITE_KEY, view)
      setAsked(view.live === null ? goal : null)
      if (view.live === null) return
      if (goal === 'qr') setQr(true)
      else
        setSaid(
          await shareOrCopy({
            title: FRIEND_INVITE.shareTitle,
            text: FRIEND_INVITE.shareText,
            url: view.live.url,
          }),
        )
    })
  const cancel = () =>
    run(async () => {
      await source.cancel()
      client.setQueryData<FriendInviteView>(
        INVITE_KEY,
        (view) => view && { ...view, live: null },
      )
      setSaid('cancelled')
    })
  const lost = isError && data === undefined
  return {
    view: data,
    lost,
    busy,
    said,
    asked,
    qr,
    want,
    cancel,
    setAsked,
    setQr,
  }
}

/** Her invite on Adicionar. */
export function FriendInvitePanel({
  source = SITE,
}: {
  source?: InviteSource
}) {
  const invite = useInvite(source)
  const { view, busy, asked, want } = invite
  const live = view?.live
  return (
    <section
      aria-label={FRIEND_INVITE.title}
      className="flex flex-col items-start gap-3"
    >
      <div className="flex w-full flex-wrap gap-2">
        <Button
          type="button"
          icon="share"
          aria-disabled={busy}
          onClick={() => void want('send')}
        >
          {FRIEND_INVITE.send}
        </Button>
        <Button
          type="button"
          variant="secondary"
          aria-haspopup="dialog"
          aria-disabled={busy}
          onClick={() => void want('qr')}
        >
          {FRIEND_INVITE.showQr}
        </Button>
      </div>
      <InviteAnswer said={invite.said} url={live?.url} />
      {asked && view?.profile === 'hidden' && (
        <Alert>{FRIEND_INVITE.hidden}</Alert>
      )}
      {asked && view?.profile === 'closed' && (
        <ClosedProfile
          busy={busy}
          onOpen={() => void want(asked, true)}
          onLater={() => invite.setAsked(null)}
        />
      )}
      {invite.lost ? (
        <NotOpened>{FRIEND_INVITE.notOpened}</NotOpened>
      ) : (
        <InviteUntil
          live={view?.profile === 'open' ? view.live : null}
          busy={busy}
          onCancel={() => void invite.cancel()}
        />
      )}
      {invite.qr && live && (
        <InviteQr url={live.url} onClose={() => invite.setQr(false)} />
      )}
    </section>
  )
}

/** A part of an open page that did not come (#3169): a line, read again when
 * the connection returns. */
const NotOpened = ({ children }: { children: string }) => (
  <p role="alert" className="text-body-m text-fg-2">
    {children}
  </p>
)

/** The day it works until, and the way to end it; how it works, before. */
function InviteUntil({
  live,
  busy,
  onCancel,
}: {
  live: FriendInviteView['live']
  busy: boolean
  onCancel: () => void
}) {
  if (!live)
    return <p className="text-caption text-fg-2">{FRIEND_INVITE.lead}</p>
  return (
    <div className="flex flex-wrap items-center gap-x-3">
      <p className="text-caption text-fg-2">
        {FRIEND_INVITE.until(live.lastDay)}
      </p>
      <Button
        type="button"
        variant="neutral"
        size="compact"
        aria-disabled={busy}
        onClick={onCancel}
      >
        {FRIEND_INVITE.cancel}
      </Button>
    </div>
  )
}

function InviteQr({ url, onClose }: { url: string; onClose: () => void }) {
  const words = {
    title: FRIEND_INVITE.qr.title,
    lead: FRIEND_INVITE.lead,
    image: FRIEND_INVITE.qr.image,
    shareTitle: FRIEND_INVITE.shareTitle,
    shareText: FRIEND_INVITE.shareText,
    link: 'Abrir o link',
  }
  return (
    <Suspense>
      <QrDialog url={url} code={null} words={words} onClose={onClose} />
    </Suspense>
  )
}

/** What the last tap did, when the system's sheet did not say it. */
function InviteAnswer({
  said,
  url,
}: {
  said: Shared | 'failed' | 'cancelled'
  url: string | undefined
}) {
  if (said === 'failed') return <Alert>{FRIEND_INVITE.failed}</Alert>
  return (
    <>
      <div role="status" className="empty:hidden">
        {said === 'copied' && <Notice tone="ok">{FRIEND_INVITE.copied}</Notice>}
        {said === 'manual' && <p>{FRIEND_INVITE.manual}</p>}
        {said === 'cancelled' && <Notice>{FRIEND_INVITE.cancelled}</Notice>}
      </div>
      {said === 'manual' && url && (
        <Input
          aria-label={FRIEND_INVITE.link}
          readOnly
          value={url}
          onFocus={(event) => event.currentTarget.select()}
        />
      )}
    </>
  )
}

/** A closed Perfil has no invite: what opening it shows, and the way on. */
function ClosedProfile({
  busy,
  onOpen,
  onLater,
}: {
  busy: boolean
  onOpen: () => void
  onLater: () => void
}) {
  const words = FRIEND_INVITE.closed
  return (
    <div
      role="group"
      aria-label={words.title}
      className="flex flex-col gap-3 rounded-md border border-line bg-raised p-4"
    >
      <h2 className="text-title-s">{words.title}</h2>
      <p className="text-body-m text-fg-2">{words.text}</p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" aria-disabled={busy} onClick={onOpen}>
          {words.open}
        </Button>
        <Button type="button" variant="neutral" onClick={onLater}>
          {words.later}
        </Button>
      </div>
    </div>
  )
}

// --- the invite someone opened --------------------------------------------------------------------------------------

/** The code waits here, in this tab alone, while she signs in: the way back
 * from the login travels in an address, where a code must not be. */
const WAITING = 'convite'

const waitingKey = (handle: string) => {
  if (typeof sessionStorage === 'undefined') return null
  const [whose, key = ''] = (sessionStorage.getItem(WAITING) ?? '').split(' ')
  return whose === handle ? inviteKeyOf(`#convite=${key}`) : null
}

/** The code of the address, or the one that waited for the login. */
function useInviteKey(handle: string, signedIn: boolean) {
  const hash = useLocation({ select: (location) => location.hash })
  const [waiting] = useState(() => (signedIn ? waitingKey(handle) : null))
  return inviteKeyOf(`#${hash}`) ?? waiting
}

/** Who invites; nothing while the link opens no invite for her. */
function useInviter(handle: string, key: string | null) {
  return useQuery({
    queryKey: ['opened-invite', handle, key],
    queryFn: () => readInviter({ data: { handle, key: key ?? '' } }),
    enabled: key !== null,
    retry: false,
    staleTime: Infinity,
    gcTime: 0,
  })
}

/** The invite the address of a Perfil carries, over it; nothing when it
 * carries none, or one that no longer works for her. */
export function OpenedInvite({
  handle,
  signedIn,
  onAccepted,
}: {
  handle: string
  signedIn: boolean
  /** She follows `handle` now. */
  onAccepted: () => void
}) {
  const key = useInviteKey(handle, signedIn)
  const navigate = useNavigate()
  const router = useRouter()
  const [closed, setClosed] = useState<string | null>(null)
  const [answer, setAnswer] = useState<string>()
  const { data: inviter, isError } = useInviter(handle, key)
  /** The code leaves the address, so a copy of it invites no one. */
  const leave = () => {
    setClosed(key)
    sessionStorage.removeItem(WAITING)
    void navigate({ to: '.', search: true, replace: true, resetScroll: false })
  }
  async function accept(open: boolean) {
    if (key === null) return undefined
    if (!signedIn) {
      sessionStorage.setItem(WAITING, `${handle} ${key}`)
      await router.navigate({ href: signInPath(`/u/${handle}`) })
      return undefined
    }
    const done = await acceptOpenedInvite({ data: { handle, key, open } })
    if ('refused' in done) return done.refused
    const { done: both, closed } = FRIEND_INVITE.accept
    setAnswer((done.mutual ? both : closed.done)(done.accepted))
    leave()
    onAccepted()
    return undefined
  }
  return (
    <>
      {answer && <Notice tone="ok">{answer}</Notice>}
      {isError && <NotOpened>{FRIEND_INVITE.accept.notOpened}</NotOpened>}
      {inviter && (
        <InviteSheet
          name={inviter.name}
          closed={inviter.closed}
          open={closed !== key}
          onClose={leave}
          onAccept={accept}
        />
      )}
    </>
  )
}
