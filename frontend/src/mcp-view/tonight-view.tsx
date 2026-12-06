// Hoje é este (#398) in the Cartaz's MCP Apps view: the same piece as the
// Session's page (`ui/session-tonight.tsx`), over the Cartaz. "Sugerir com
// os Votos de agora" shows the suggestion in place, and Confirmar calls
// `confirm_tonight` through the host, then tells the chat, as Enviar does
// with `answer_billboard`. Todos toparam (#647) goes above it, and its
// Confirmar records that film.

import type { Billboard } from '@filmes/engine'
import { useState, type FormEvent } from 'react'
import { Alert } from '../ui/kit/status'
import { SessionAllYes } from '../ui/session-all-yes'
import { SessionTonight } from '../ui/session-tonight'
import { TONIGHT } from '../ui/session-tonight.copy'
import type { Host } from './billboard-view'
import { errorCodeOf, type ToolResult } from './view-model'

type Tonight = NonNullable<Billboard['tonight']>

/** A film to confirm: its IMDb id and title. */
type Chosen = { film: string; title: string }

/** Records the film with `confirm_tonight`: whether it went. */
async function confirmed(host: Host, session: string, chosen: Chosen) {
  const result: ToolResult | null = await host
    .callTool('confirm_tonight', { session, film: chosen.film })
    .catch(() => null)
  if (result === null || result.isError || errorCodeOf(result) !== null)
    return false
  await host.sendMessage(TONIGHT.told(chosen.title)).catch(() => {})
  return true
}

/** The film a Confirmar form posts (`filme`), with its title. */
function chosenOf(
  form: HTMLFormElement,
  billboard: Billboard,
  tonight: Tonight,
): Chosen {
  const posted = new FormData(form).get('filme')
  const film = typeof posted === 'string' ? posted : tonight.film
  const card = billboard.films.find((f) => f.id === film)
  return {
    film,
    title: film === tonight.film ? tonight.title : (card?.title ?? film),
  }
}

/** The names of who has not voted, "você" for the Dono who looks. */
function waitingNames(billboard: Billboard, tonight: Tonight) {
  const missing = new Set(tonight.waiting)
  return billboard.attendees
    .filter((person) => missing.has(person.slug))
    .map((person) => (person.owner ? 'você' : person.name))
}

/** Confirmar's state: the film confirmed (null before), refused, and the
 * form's post. */
function useConfirm(host: Host, billboard: Billboard, tonight: Tonight) {
  const [done, setDone] = useState<Chosen | null>(
    tonight.confirmed ? tonight : null,
  )
  const [busy, setBusy] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const submit = async (chosen: Chosen) => {
    setBusy('hoje')
    const ok = await confirmed(host, billboard.session, chosen)
    setBusy(null)
    setFailed(!ok)
    if (ok) setDone(chosen)
  }
  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    void submit(chosenOf(event.currentTarget, billboard, tonight))
  }
  return { done, failed, post: { onSubmit, busy } }
}

/** Tonight as it shows: the film confirmed here, its Motivo only when it
 * is the suggestion's. */
const shownTonight = (tonight: Tonight, done: Chosen | null): Tonight =>
  done === null
    ? tonight
    : {
        ...tonight,
        ...done,
        reason: done.film === tonight.film ? tonight.reason : null,
        confirmed: true,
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
  const { done, failed, post } = useConfirm(host, billboard, tonight)
  const attends = billboard.attendees.some((person) => person.owner)
  const waiting = waitingNames(billboard, tonight)
  const confirm = attends ? { action: '', post } : null
  const allYes = billboard.films.find((f) => f.id === tonight.allYes[0])
  return (
    <div className="mb-md flex flex-col gap-sm">
      {allYes && done === null && (
        <SessionAllYes
          film={allYes.id}
          title={allYes.title}
          confirm={confirm}
        />
      )}
      <SessionTonight
        tonight={shownTonight(tonight, done)}
        waiting={waiting}
        shown={waiting.length === 0 || asked}
        confirm={confirm}
        ask={attends ? () => setAsked(true) : null}
        details={
          billboard.films.find((f) => f.id === tonight.film)?.details ?? null
        }
      />
      {failed && <Alert>{TONIGHT.failed}</Alert>}
    </div>
  )
}
