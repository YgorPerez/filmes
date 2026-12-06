// Hoje é este (#398) in the Cartaz's MCP Apps view: the same piece as the
// Session's page (`ui/session-tonight.tsx`), over the Cartaz. "Sugerir com
// os Votos de agora" shows the suggestion in place, and Confirmar calls
// `confirm_tonight` through the host, then tells the chat, as Enviar does
// with `answer_billboard`.

import type { Billboard } from '@filmes/engine'
import { useState, type FormEvent } from 'react'
import { Alert } from '../ui/kit/status'
import { SessionTonight } from '../ui/session-tonight'
import { TONIGHT } from '../ui/session-tonight.copy'
import type { Host } from './billboard-view'
import { errorCodeOf, type ToolResult } from './view-model'

type Tonight = NonNullable<Billboard['tonight']>

/** Records the film with `confirm_tonight`: whether it went. */
async function confirmed(host: Host, session: string, tonight: Tonight) {
  const result: ToolResult | null = await host
    .callTool('confirm_tonight', { session, film: tonight.film })
    .catch(() => null)
  if (result === null || result.isError || errorCodeOf(result) !== null)
    return false
  await host.sendMessage(TONIGHT.told(tonight.title)).catch(() => {})
  return true
}

/** The names of who has not voted, "você" for the Dono who looks. */
function waitingNames(billboard: Billboard, tonight: Tonight) {
  const missing = new Set(tonight.waiting)
  return billboard.attendees
    .filter((person) => missing.has(person.slug))
    .map((person) => (person.owner ? 'você' : person.name))
}

/** Confirmar's state: confirmed, refused, and the form's post. */
function useConfirm(host: Host, session: string, tonight: Tonight) {
  const [done, setDone] = useState(tonight.confirmed)
  const [busy, setBusy] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const submit = async () => {
    setBusy('hoje')
    const ok = await confirmed(host, session, tonight)
    setBusy(null)
    setFailed(!ok)
    setDone(ok)
  }
  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    void submit()
  }
  return { done, failed, post: { onSubmit, busy } }
}

/** Hoje é este over the Cartaz; Confirmar and the ask only for a Dono
 * among the Presentes (the one who looks, "Você"). */
export function TonightView({
  billboard,
  tonight,
  host,
}: {
  billboard: Billboard
  tonight: Tonight
  host: Host
}) {
  const [asked, setAsked] = useState(false)
  const { done, failed, post } = useConfirm(host, billboard.session, tonight)
  const attends = billboard.attendees.some((person) => person.owner)
  const waiting = waitingNames(billboard, tonight)
  return (
    <div className="mb-md flex flex-col gap-sm">
      <SessionTonight
        tonight={{ ...tonight, confirmed: done }}
        waiting={waiting}
        shown={waiting.length === 0 || asked}
        confirm={attends ? { action: '', post } : null}
        ask={attends ? () => setAsked(true) : null}
        details={
          billboard.films.find((f) => f.id === tonight.film)?.details ?? null
        }
      />
      {failed && <Alert>{TONIGHT.failed}</Alert>}
    </div>
  )
}
