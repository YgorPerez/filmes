import {
  restoreUnseen,
  unseeFilm,
  unseenToTrakt,
  type Engine,
  type Outcome,
} from '@filmes/engine'
import { UNSEE_UNDO_MS } from '#/content/person-action'
import { appEngine, logEngineError } from './engine'
import type { Owner } from './owners'

// Não vi on the film page (#2029, map #2026). The engine deletes her app Já visto, Nota and logged watch of the film in one
// write (`unseeFilm`) and gives back what it took out (`undo`). The app holds that here, in the process, for
// `UNSEE_UNDO_MS`: "Desfazer" within it puts it all back (`restoreUnseen`) and nothing goes to Trakt; once it runs out, the
// removal goes to her Trakt (`unseenToTrakt`), whether she is still on the page or not. A Trakt failure is a line in the
// log, never an error on the page: the film stays not seen. A restart drops what it held: "Desfazer" is gone, and so is the
// send to Trakt, as a write the app never finished. Server only.

/** What "Desfazer" finds: back, nothing held (the time ran out), or the engine refused. */
export type RestoreOutcome = 'restored' | 'expired' | Outcome<unknown>

export interface Unseer {
  unsee(owner: Owner, film: string): Promise<Outcome<unknown>>
  restore(owner: Owner, film: string): Promise<RestoreOutcome>
}

/** Runs `send` after `ms`; the function cancels it. */
export type Schedule = (send: () => void, ms: number) => () => void

const timeout: Schedule = (send, ms) => {
  const timer = setTimeout(send, ms)
  // The process does not wait for a pending send to exit.
  timer.unref()
  return () => clearTimeout(timer)
}

interface Held {
  readonly undo: string
  readonly cancel: () => void
}

const authorOf = (owner: Owner) => ({ name: owner.name, email: owner.email })

/** Não vi with its "Desfazer" on `engine`, the Trakt send held by `schedule`. */
export function makeUnseer(
  engine: Engine,
  schedule: Schedule = timeout,
): Unseer {
  const held = new Map<string, Held>()
  const keyOf = (owner: Owner, film: string) => `${owner.person}\u0000${film}`

  const sendToTrakt = async (owner: Owner, film: string) => {
    const sent = await engine.run(
      unseenToTrakt({ person: owner.person, film }),
      { owner: owner.person },
    )
    if (sent.exitCode !== 0) logEngineError(sent)
    else
      for (const warning of sent.output.warnings ?? [])
        console.warn(`engine: unsee: ${warning}`)
  }

  return {
    async unsee(owner, film) {
      const done = await engine.run(
        unseeFilm({ person: owner.person, film, author: authorOf(owner) }),
        { owner: owner.person },
      )
      if (done.exitCode !== 0) return done
      const key = keyOf(owner, film)
      held.get(key)?.cancel()
      const cancel = schedule(() => {
        if (held.get(key)?.cancel !== cancel) return
        held.delete(key)
        void sendToTrakt(owner, film)
      }, UNSEE_UNDO_MS)
      held.set(key, { undo: done.output.undo, cancel })
      return done
    },
    async restore(owner, film) {
      const key = keyOf(owner, film)
      const hold = held.get(key)
      if (hold === undefined) return 'expired'
      hold.cancel()
      held.delete(key)
      const back = await engine.run(
        restoreUnseen({
          person: owner.person,
          film,
          undo: hold.undo,
          author: authorOf(owner),
        }),
        { owner: owner.person },
      )
      return back.exitCode === 0 ? 'restored' : back
    },
  }
}

let app: Unseer | undefined

/** The process's Não vi, on the app's engine. */
export const appUnseer = (): Unseer => (app ??= makeUnseer(appEngine()))
