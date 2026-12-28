import type { Code, TvSite } from './site'

/** How the pairing shows, and how it waits. */
export type PairingScreen = {
  code: (code: Code) => void
  /** No code to show: too many asked from this network, or no answer. */
  trouble: (why: 'busy' | 'offline') => void
  /** Keeps the screen on while a code shows (#4641): a TV whose screensaver
   * comes on stops asking whether it was confirmed. */
  awake: (on: boolean) => void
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
  screen.awake(true)
  try {
    for (;;) {
      await wait(code.interval * 1000)
      // The server is who says it ran out: this TV's clock may have stopped.
      const answer = await site.confirmed(code)
      if (answer !== 'waiting') return answer
    }
  } finally {
    screen.awake(false)
  }
}

/** The browser's screen wake lock, asked again when the page shows again: the
 * browser lets it go when the page is hidden. */
export function screenAwake() {
  let wanted = false
  let lock: Promise<WakeLockSentinel | undefined> | undefined
  const follow = () => {
    if (!wanted || document.hidden) {
      void lock?.then((held) => held?.release())
      lock = undefined
      return
    }
    // Missing on a page without HTTPS; a refusal leaves the screen to dim, and
    // the code still shows.
    lock ??= (navigator as Partial<Navigator>).wakeLock
      ?.request('screen')
      .catch(() => undefined)
  }
  document.addEventListener('visibilitychange', follow)
  return (on: boolean) => {
    wanted = on
    follow()
  }
}
