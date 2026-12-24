import { PENDING_EDITS } from '@filmes/finder/edit-words'
import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { editLabel, type Edit } from '@filmes/finder/edits'
import {
  discardEdit,
  editsWait,
  subscribeEdits,
  pendingEdits,
  retryEdit,
  syncEdits,
} from '#/content/edits'
import { ShadcnButton as Button } from './shadcn/button'

type Rows = Edit[] | null | undefined

function guardLogout(
  person: string,
  signal: AbortSignal,
  refresh: () => void,
  setLogout: (form: HTMLFormElement) => void,
) {
  const free = new WeakSet<HTMLFormElement>()
  const leaving = (event: SubmitEvent) => {
    const form = event.target
    if (
      !(form instanceof HTMLFormElement) ||
      new URL(form.action).pathname !== '/auth/logout' ||
      // Nothing of hers waits: this is the sign-out below.
      free.delete(form)
    )
      return
    // The edits are read as she leaves, whatever this tab last heard.
    event.preventDefault()
    event.stopImmediatePropagation()
    void editsWait(person).then((waits) => {
      if (waits) {
        refresh()
        setLogout(form)
        return
      }
      free.add(form)
      form.requestSubmit()
    })
  }
  window.addEventListener('submit', leaving, { capture: true, signal })
}

function watchEdits(
  person: string,
  client: ReturnType<typeof useQueryClient>,
  setRows: (rows: Rows) => void,
  setSynced: (value: boolean) => void,
  setLogout: (form: HTMLFormElement) => void,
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
  const [logout, setLogout] = useState<HTMLFormElement>()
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
    if (!send) await discardEdit(person, one?.id, one?.conflict)
    else if (one) {
      await resend(one)
    } else {
      await syncEdits(person, client).catch(() => undefined)
      if (await editsWait(person))
        window.alert(
          'Não foi possível enviar. Suas alterações continuam neste aparelho.',
        )
    }
    if (!one && !(await editsWait(person))) logout?.requestSubmit()
  }
  if (error)
    return (
      <p role="alert">Não foi possível acessar as alterações neste aparelho.</p>
    )
  if (rows && !rows.length)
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
  logout?: HTMLFormElement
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
        <p role="status">
          {PENDING_EDITS.kept}. Envio automático quando houver conexão.
        </p>
      )}
      {rows?.map((row) => (
        <EditRow key={row.id} row={row} busy={busy} resolve={resolve} />
      ))}
      {logout && (
        <div className="flex flex-wrap gap-2">
          <p>{PENDING_EDITS.leave.note}</p>
          <Button
            variant="secondary"
            disabled={!rows || busy || rows.some((row) => row.conflict)}
            onClick={() => void resolve(true)}
          >
            {PENDING_EDITS.leave.send}
          </Button>
          <Button
            variant="secondary"
            disabled={rows === null || busy}
            onClick={() => {
              if (
                window.confirm(
                  `${PENDING_EDITS.leave.confirm} ${PENDING_EDITS.leave.final}`,
                )
              )
                void resolve(false)
            }}
          >
            {PENDING_EDITS.leave.discard}
          </Button>
          <Button variant="secondary" disabled={busy} onClick={cancel}>
            Cancelar
          </Button>
        </div>
      )}
    </aside>
  )
}
