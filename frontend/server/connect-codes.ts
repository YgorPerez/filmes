// The codes of "Conectar celular" (#3035): each connects one phone to the TV
// that shows it. Only the live connections' process keeps them, so a restart
// ends them all, and the TV asks for another.
import type { ClaimRefusal } from '@filmes/finder/live'
import { randomInt } from 'node:crypto'

/** How long a code may be scanned, in seconds. */
export const CODE_LIFETIME = 300
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ'

type Code = { tv: string; household: string; until: number; used: boolean }

export function connectCodes(now: () => number = Date.now) {
  const codes = new Map<string, Code>()
  /** Forgets the codes too old to say what became of them. */
  function prune() {
    for (const [code, { until }] of codes)
      if (now() >= until + CODE_LIFETIME * 1000) codes.delete(code)
  }
  function end(tv: string) {
    for (const code of codes.values())
      if (code.tv === tv) code.until = Math.min(code.until, now())
  }
  return {
    /** Ends the codes of a TV that left. */
    end,
    /** The TV's one live code. */
    issue: (tv: string, household: string) => {
      prune()
      end(tv)
      let code: string
      do {
        code = Array.from(
          { length: 8 },
          () => ALPHABET[randomInt(ALPHABET.length)],
        ).join('')
      } while (codes.has(code))
      const until = now() + CODE_LIFETIME * 1000
      codes.set(code, { tv, household, until, used: false })
      return code
    },
    /** Spends the code at once, before anything is awaited. A phone of
     * another Casa does not spend it. */
    claim: (
      code: string,
      household: string,
    ): { tv: string } | { refused: ClaimRefusal } => {
      const entry = codes.get(code)
      if (!entry) return { refused: 'invalid' }
      if (entry.household !== household) return { refused: 'household' }
      if (entry.used) return { refused: 'used' }
      if (now() >= entry.until) return { refused: 'expired' }
      entry.used = true
      return { tv: entry.tv }
    },
    /** Gives back a code whose connection could not be saved. */
    restore: (code: string) => {
      const entry = codes.get(code)
      if (entry) entry.used = false
    },
  }
}
