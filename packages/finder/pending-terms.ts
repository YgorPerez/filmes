import type { PlaybackTerms } from './client.ts'

/** The terms to ask `people` about. What this device knows can be from before
 * one of them accepted on another, so she is asked only after `read` says it
 * again; with no answer, what it knows stands. */
export async function termsToAsk(
  known: PlaybackTerms | undefined,
  people: readonly string[],
  read: () => Promise<PlaybackTerms | undefined>,
) {
  if (!people.some((person) => known?.pending.includes(person))) return known
  return read().catch(() => known)
}
