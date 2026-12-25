import { PENDING_EDITS } from '@filmes/finder/edit-words'
import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { editLabel, type Edit } from '@filmes/finder/edits'
import {
  discardEdit,
  editsLeft,
  subscribeEdits,
  pendingEdits,
  retryEdit,
  syncEdits,
} from '#/content/edits'
import { ShadcnButton as Button } from './shadcn/button'
import { forgetRatings, saveRatings, unsavedRatings } from './unsaved-ratings'

type Rows = Edit[] | null | undefined

/** What of hers a sign-out would leave in this browser. */
async function leftBehind(person: string) {
  return { ...(await editsLeft(person)), ratings: unsavedRatings(person) }
}
/** A sign-out that waits for her answer; `go` asks nothing more. */
type Leaving = Awaited<ReturnType<typeof leftBehind>> & { go: () => void }

function guardLogout(
  person: string,
  signal: AbortSignal,
  refresh: () => void,
  setLogout: (leaving: Leaving) => void,
) {
  const free = new WeakSet<HTMLFormElement>()
  const leaving = (event: SubmitEvent) => {
    const form = event.target
    if (
      !(form instanceof HTMLFormElement) ||
      new URL(form.action).pathname !== '/auth/logout' ||
      // Answered, or nothing of hers waits: this is `go` below.
      free.delete(form)
    )
      return
    // What waits is read as she leaves, whatever this tab last heard.
    event.preventDefault()
    event.stopImmediatePropagation()
    const go = () => {
      // With no Nota, what is left of the draft is only what she passed over.
      forgetRatings(person)
      free.add(form)
      form.requestSubmit()
    }
    void leftBehind(person).then((left) => {
      if (!left.waits && !left.unread && !left.ratings) return go()
      refresh()
      setLogout({ ...left, go })
    })
  }
  window.addEventListener('submit', leaving, { capture: true, signal })
}

function watchEdits(
  person: string,
  client: ReturnType<typeof useQueryClient>,
  setRows: (rows: Rows) => void,
  setSynced: (value: boolean) => void,
  setLogout: (leaving: Leaving) => void,
) {
  let revision = 0
  const hide = () => {
    revision++
    setRows([])
    setSynced(false)
  }
  const refresh = () => {
    hide()
    const current = revision
    if (document.hidden) return
    void pendingEdits(person).then(
      (next) => {
        if (current === revision) setRows(next)
      },
      () => {
        if (current === revision) setRows(null)
      },
    )
  }
  const controller = new AbortController()
  const { signal } = controller
  const reconnect = (event?: Event) => {
    // Ordinary offline edits stay pending until delivery actually finishes.
    // Clearing them on 'online' would signal success before the server replies.
    if (event?.type !== 'online') refresh()
    void syncEdits(person, client).then((author) => {
      if (signal.aborted) return
      if (author === person) setSynced(true)
      else refresh()
    }, refresh)
  }
  reconnect()
  window.addEventListener('offline', refresh, { signal })
  window.addEventListener('blur', hide, { signal })
  window.addEventListener('pageshow', reconnect, { signal })
  document.addEventListener('visibilitychange', refresh, { signal })
  window.addEventListener('online', reconnect, { signal })
  window.addEventListener('focus', reconnect, { signal })
  guardLogout(person, signal, refresh, setLogout)
  const stop = subscribeEdits(refresh)
  return () => {
    revision++
    stop()
    controller.abort()
  }
}

export function PendingEdits({ person }: { person: string }) {
  return <AuthorEdits key={person} person={person} />
}
async function resend(edit: Edit) {
  const result = await retryEdit(edit)
  if (result.to && !result.pending) location.assign(result.to)
}

function AuthorEdits({ person }: { person: string }) {
  const client = useQueryClient()
  const [rows, setRows] = useState<Rows>([])
  const [logout, setLogout] = useState<Leaving>()
  const [busy, setBusy] = useState(false)
  const [synced, setSynced] = useState(false)
  const [error, setError] = useState(false)
  useEffect(
    () => watchEdits(person, client, setRows, setSynced, setLogout),
    [person, client],
  )
  function resolve(send: boolean, one?: Edit) {
    setBusy(true)
    return apply(send, one)
      .catch(() => setError(true))
      .finally(() => setBusy(false))
  }
  async function apply(send: boolean, one?: Edit) {
    if (!one) return logout && leave(send, logout)
    if (send) await resend(one)
    else await discardEdit(person, one.id, one.conflict)
  }
  async function leave(send: boolean, { go, unread }: Leaving) {
    if (send) {
      await syncEdits(person, client).catch(() => undefined)
      await saveRatings(person)
    } else {
      await discardEdit(person).catch((failed: unknown) => {
        // She was told that what cannot be read stays.
        if (!unread) throw failed
      })
      forgetRatings(person)
    }
    const left = await leftBehind(person)
    if (!left.waits && !left.ratings && (unread || !left.unread)) return go()
    setLogout({ ...left, go })
    if (send && (left.waits || left.ratings))
      window.alert(
        'Não foi possível enviar. Suas alterações continuam neste aparelho.',
      )
  }
  if (error)
    return (
      <p role="alert">Não foi possível acessar as alterações neste aparelho.</p>
    )
  if (rows && !rows.length && !logout?.ratings && !logout?.unread)
    return synced ? (
      <p role="status" className="px-4 py-2">
        {PENDING_EDITS.synced}
      </p>
    ) : null
  return (
    <EditChoices
      rows={rows}
      busy={busy}
      logout={logout}
      resolve={resolve}
      cancel={() => setLogout(undefined)}
    />
  )
}
function EditRow({
  row,
  busy,
  resolve,
}: {
  row: Edit
  busy: boolean
  resolve: (send: boolean, one?: Edit) => Promise<void>
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span>{editLabel(row)}</span>
      {row.conflict && <span>{PENDING_EDITS.conflict(row.current)}</span>}
      <Button
        variant="secondary"
        disabled={busy}
        onClick={() => void resolve(true, row)}
      >
        {PENDING_EDITS.send(!!row.conflict)}
      </Button>
      <Button
        variant="secondary"
        disabled={busy}
        onClick={() => void resolve(false, row)}
      >
        {PENDING_EDITS.discard(!!row.conflict)}
      </Button>
    </div>
  )
}

function EditChoices({
  rows,
  busy,
  logout,
  resolve,
  cancel,
}: {
  rows: Rows
  busy: boolean
  logout?: Leaving
  resolve: (send: boolean, one?: Edit) => Promise<void>
  cancel: () => void
}) {
  return (
    <aside
      className="sticky top-0 z-40 flex max-h-[45dvh] flex-col gap-2 overflow-auto bg-raised p-4"
      aria-label="Alterações pendentes"
    >
      {!rows ? (
        <a href="/entrar">
          Conecte-se e confirme sua Conta para acessar as alterações.
        </a>
      ) : (
        rows.length > 0 && (
          <p role="status">
            {PENDING_EDITS.kept}. Envio automático quando houver conexão.
          </p>
        )
      )}
      {rows?.map((row) => (
        <EditRow key={row.id} row={row} busy={busy} resolve={resolve} />
      ))}
      {logout && (
        <LeaveChoices
          rows={rows}
          busy={busy}
          logout={logout}
          resolve={resolve}
          cancel={cancel}
        />
      )}
    </aside>
  )
}

type LeaveProps = {
  rows: Rows
  busy: boolean
  logout: Leaving
  resolve: (send: boolean) => Promise<void>
}

/** What waits besides the edits, and what she does with all of it. */
function LeaveChoices({
  cancel,
  ...props
}: LeaveProps & { cancel: () => void }) {
  const { busy, logout } = props
  const words = PENDING_EDITS.leave
  return (
    <div className="flex flex-wrap gap-2">
      {logout.ratings > 0 && (
        <p role="status">{words.ratings(logout.ratings)}</p>
      )}
      {logout.unread && <p role="status">{words.unread}</p>}
      {!logout.waits && !logout.ratings ? (
        // Only what could not be read: nothing to send nor discard.
        <Button variant="secondary" onClick={logout.go}>
          {words.anyway}
        </Button>
      ) : (
        <SendOrDiscard {...props} />
      )}
      <Button variant="secondary" disabled={busy} onClick={cancel}>
        Cancelar
      </Button>
    </div>
  )
}

function SendOrDiscard({
  rows,
  busy,
  logout: { ratings, waits },
  resolve,
}: LeaveProps) {
  const words = PENDING_EDITS.leave
  const confirm = ratings ? words.confirmRatings : words.confirm
  return (
    <>
      <p>{words.note}</p>
      <Button
        variant="secondary"
        disabled={!rows || busy || rows.some((row) => row.conflict)}
        onClick={() => void resolve(true)}
      >
        {words.send}
      </Button>
      <Button
        variant="secondary"
        // Of hers, only once the page knows that it is she.
        disabled={(rows === null && waits) || busy}
        onClick={() => {
          if (window.confirm(`${confirm} ${words.final}`)) void resolve(false)
        }}
      >
        {words.discard}
      </Button>
    </>
  )
}
