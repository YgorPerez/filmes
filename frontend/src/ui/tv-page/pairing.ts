import type { Code, TvSite } from './site'

/** How the pairing shows, and how it waits. */
export type PairingScreen = {
  code: (code: Code) => void
  /** No code to show: too many asked from this network, or no answer. */
  trouble: (why: 'busy' | 'offline') => void
}

/** One code on the screen, until it is confirmed or runs out (#4024). */
export async function pairing(
  site: Pick<TvSite, 'code' | 'confirmed'>,
  screen: PairingScreen,
  wait: (ms: number) => Promise<void>,
): Promise<'confirmed' | 'expired'> {
  let code = await site.code()
  while (typeof code === 'string') {
    screen.trouble(code)
    await wait(code === 'busy' ? 60_000 : 5000)
    code = await site.code()
  }
  screen.code(code)
  for (;;) {
    await wait(code.interval * 1000)
    // The server is who says it ran out: this TV's clock may have stopped.
    const answer = await site.confirmed(code)
    if (answer !== 'waiting') return answer
  }
}
