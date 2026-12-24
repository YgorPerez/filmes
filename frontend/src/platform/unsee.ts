import {
  restoreUnseen,
  sendDueUnseen,
  unseeFilm,
  type Engine,
  type Outcome,
  type UnseeResult,
} from '@filmes/engine'
import { UNSEE_UNDO_MS } from '#/content/person-action'
import type { Acting } from './people'

// Não vi on the film page (#2029, map #2026). The engine deletes her app Já visto, Nota and logged watch of the film in one
// write (`unseeFilm`) and holds what it took out in the DataStore until a due time `UNSEE_UNDO_MS` away: "Desfazer"
// before it puts it all back (`restoreUnseen`), from this process or the other container of a blue-green switch. This
// module holds only the timer of the sends: at each due time, and once as the app starts (a restart drops the timers),
// it asks the engine to send the due holds to Trakt (`sendDueUnseen`), which claims each in a store transaction first,
// so an undone one never goes and none goes twice. A Trakt failure is a line in the log, never an error on the page:
// the film stays not seen. Server only.

/** What "Desfazer" finds: back, nothing held (the time ran out), or the engine refused. */
export type RestoreOutcome = 'restored' | 'expired' | Outcome<unknown>

/** Não vi, its "Desfazer" and the timer of its sends to Trakt. */
export interface UnseenSends {
  unsee(owner: Acting, film: string): Promise<Outcome<UnseeResult>>
  restore(owner: Acting, film: string): Promise<RestoreOutcome>
  /** Sends what is already due and sets the timer for the next one. */
  start(): Promise<void>
}

/** Runs `send` after `ms`; the function cancels it. */
export type Schedule = (send: () => void, ms: number) => () => void

const timeout: Schedule = (send, ms) => {
  const timer = setTimeout(send, ms)
  // The process does not wait for a pending send to exit.
  timer.unref()
  return () => clearTimeout(timer)
}

const authorOf = (owner: Acting) => ({ name: owner.name, email: owner.email })

/** Sends the due holds and logs what went wrong; the next due time, if any. */
async function sendAndLog(engine: Engine): Promise<string | null> {
  const out = await engine.run(sendDueUnseen)
  if (out.exitCode !== 0) {
    const { code, message } = out.output.error
    console.error(`engine: unsee: ${code}: ${message}`)
    return null
  }
  for (const { warnings = [] } of out.output.sent)
    for (const warning of warnings) console.warn(`engine: unsee: ${warning}`)
  return out.output.next
}

/** Não vi on `engine`, its sends timed by `schedule`. */
export function makeUnseenSends(
  engine: Engine,
  {
    undoMs = UNSEE_UNDO_MS,
    schedule = timeout,
  }: { readonly undoMs?: number; readonly schedule?: Schedule } = {},
): UnseenSends {
  /** The timer set, by its due time. */
  let timer: { readonly at: number; readonly cancel: () => void } | null = null

  const wake = (due: string) => {
    const at = Date.parse(due)
    if (timer !== null && timer.at <= at) return
    timer?.cancel()
    timer = {
      at,
      cancel: schedule(
        () => {
          timer = null
          void sendDue()
        },
        Math.max(0, at - Date.now()),
      ),
    }
  }

  const sendDue = async () => {
    const next = await sendAndLog(engine)
    if (next !== null) wake(next)
  }

  return {
    async unsee(owner, film) {
      const done = await engine.run(
        unseeFilm({
          person: owner.person,
          film,
          undoMs,
          author: authorOf(owner),
        }),
        { owner: owner.person },
      )
      if (done.exitCode === 0) wake(done.output.due)
      return done
    },
    async restore(owner, film) {
      const back = await engine.run(
        restoreUnseen({ person: owner.person, film, author: authorOf(owner) }),
        { owner: owner.person },
      )
      if (back.exitCode === 0) return 'restored'
      return back.output.error.reason === 'undo_expired' ? 'expired' : back
    },
    start: sendDue,
  }
}
