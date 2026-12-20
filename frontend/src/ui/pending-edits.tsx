import { useEffect, useState } from 'react'
import { editLabel, type Edit } from '@filmes/finder/edits'
import {
  discardEdit,
  hasPendingEdits,
  editEvent,
  pendingEdits,
  retryEdit,
  unlockEdits,
} from '#/content/edits'
import { buttonClass } from './ds/button-class'

export function PendingEdits({ person }: { person: string }) {
  const [rows, setRows] = useState<Edit[] | null>([])
  const [logout, setLogout] = useState<HTMLFormElement>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  useEffect(() => {
    const refresh = () => {
      try {
        setRows(pendingEdits(person))
      } catch {
        setError(true)
      }
    }
    void unlockEdits(person).then(refresh, refresh)
    const leaving = (event: SubmitEvent) => {
      const form = event.target
      if (
        form instanceof HTMLFormElement &&
        new URL(form.action).pathname === '/auth/logout' &&
        hasPendingEdits(person)
      ) {
        event.preventDefault()
        event.stopImmediatePropagation()
        refresh()
        setLogout(form)
      }
    }
    window.addEventListener('submit', leaving, true)
    window.addEventListener(editEvent, refresh)
    function external(event: StorageEvent) {
      if (event.key?.startsWith('finder.edits.')) refresh()
    }
    window.addEventListener('storage', external)
    return () => {
      window.removeEventListener('submit', leaving, true)
      window.removeEventListener(editEvent, refresh)
      window.removeEventListener('storage', external)
    }
  }, [person])
  function resolve(send: boolean, one?: Edit) {
    setBusy(true)
    return apply(send, one)
      .catch(() => setError(true))
      .finally(() => setBusy(false))
  }
  async function apply(send: boolean, one?: Edit) {
    if (!send)
      return discardEdit(person, one?.id).then(() => {
        if (!one) logout?.requestSubmit()
      })
    if (one)
      return retryEdit(one).then((result) => {
        if (result.to && !result.pending) location.assign(result.to)
      })
    await sendAll()
  }
  async function sendAll() {
    for (const row of rows ?? []) {
      const result = await retryEdit(row)
      if (!result.to || result.pending) return
    }
    if (!hasPendingEdits(person)) logout?.requestSubmit()
  }
  const button = buttonClass({ variant: 'secondary' })
  if (error)
    return (
      <p role="alert">Não foi possível acessar as alterações neste aparelho.</p>
    )
  if (rows && !rows.length) return null
  return (
    <aside
      className="sticky top-0 z-40 flex max-h-[45dvh] flex-col gap-2 overflow-auto bg-surface p-4"
      aria-label="Alterações pendentes"
    >
      {!rows ? (
        <a href="/entrar">Entre novamente para acessar suas alterações.</a>
      ) : (
        <p role="status">Salvo neste aparelho. Falta enviar.</p>
      )}
      {rows?.map((row) => (
        <div key={row.id} className="flex flex-wrap items-center gap-2">
          <span>{editLabel(row)}</span>
          {row.conflict && (
            <span>
              No servidor · {row.current}. Substituir pela sua alteração?
            </span>
          )}
          <button
            className={button}
            disabled={busy}
            onClick={() => void resolve(true, row)}
          >
            {row.conflict ? 'Usar minha alteração' : 'Enviar alteração'}
          </button>
          <button
            className={button}
            disabled={busy}
            onClick={() => void resolve(false, row)}
          >
            {row.conflict ? 'Manter a do servidor' : 'Descartar'}
          </button>
        </div>
      ))}
      {logout && (
        <div className="flex flex-wrap gap-2">
          <button
            className={button}
            disabled={!rows || busy || rows.some((row) => row.conflict)}
            onClick={() => void resolve(true)}
          >
            Enviar e sair
          </button>
          <button
            className={button}
            disabled={busy}
            onClick={() => void resolve(false)}
          >
            Descartar e sair
          </button>
          <button className={button} onClick={() => setLogout(undefined)}>
            Cancelar
          </button>
        </div>
      )}
    </aside>
  )
}
