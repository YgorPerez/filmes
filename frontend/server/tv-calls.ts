// The one-use codes a phone or a browser opens Finder on a TV with (#4924):
// the link carries one, the TV's Finder gives it back, and only that says which
// TV opened. Only the live connections' process keeps them, each for the
// connection that asked, so a restart or a lost connection ends it.
import { randomBytes } from 'node:crypto'

/** How long the TV has to give it back, in seconds: an app that opens cold. */
export const CALL_LIFETIME = 60

type Call<Remote> = {
  remote: Remote
  /** The TV it opens, as an earlier code told it. */
  tv?: string
  until: number
}

export function tvCalls<Remote>(now: () => number = () => Date.now()) {
  const calls = new Map<string, Call<Remote>>()
  function end(remote: Remote) {
    for (const [code, call] of calls)
      if (call.remote === remote || now() >= call.until) calls.delete(code)
  }
  return {
    /** Ends the one this remote asked for. */
    end,
    /** The remote's one live code. Nobody types it, so it is long. */
    issue(remote: Remote, tv?: unknown) {
      end(remote)
      const code = randomBytes(16).toString('base64url')
      calls.set(code, {
        remote,
        ...(typeof tv === 'string' && { tv }),
        until: now() + CALL_LIFETIME * 1000,
      })
      return code
    },
    /** Good once, whoever gives it back. */
    spend(code: unknown) {
      if (typeof code !== 'string') return
      const call = calls.get(code)
      calls.delete(code)
      return call && now() < call.until ? call : undefined
    },
  }
}
