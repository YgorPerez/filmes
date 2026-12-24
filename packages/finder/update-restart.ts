// When the app restarts by itself on the JavaScript that is here (#3328): at
// the first start of an APK, before her pages, and when she comes back to the
// app with nothing to lose. What it reads of the device comes in, so the rule
// runs without one.

/** What expo-updates is doing. */
export type UpdateState = {
  /** The start's own check, or its download, is still running. */
  looking: boolean
  /** The update that is downloaded and not running, by its id. */
  waiting?: string
}

/** What stays on the device from one start to the next. */
export type Kept = {
  /** The last APK that started. */
  apk?: string
  /** The last update the app restarted for by itself. One that failed to
   * start is offered again by the site, and would restart it forever. */
  tried?: string
}

type Page = {
  kind: string
  film?: unknown
  search?: unknown
  pending?: unknown
}

/** Whether leaving `page` loses nothing she has open: Início, who is
 * watching, Você and Sobre o Finder. Any other page is a place she went to,
 * or holds something she typed or waits for. */
export const losesNothing = ({ kind, film, search, pending }: Page) =>
  kind === 'shelf'
    ? !film && !search && !pending
    : ['profiles', 'menu', 'about'].includes(kind)

let outside: 'no' | 'once' | 'open' = 'no'
/** She opens the player, the scanner or the browser from here: coming back
 * from it is not having been away. */
export function goesOut() {
  if (outside === 'no') outside = 'once'
}
/** A sheet of Android she may write in is open, and nothing says when it
 * closes: the update waits for the next start. */
export const staysOpen = () => void (outside = 'open')
/** Whether she comes back from what the app itself opened. */
export function fromOutside() {
  const own = outside !== 'no'
  if (outside === 'once') outside = 'no'
  return own
}

export function updateRestarts({
  updates,
  kept,
  apk,
  online,
  linked,
}: {
  updates: {
    state(): UpdateState
    listen(listener: () => void): () => void
    restart(): Promise<void>
  }
  kept: { read(): Promise<Kept>; write(next: Kept): Promise<void> }
  /** The code of the APK installed. */
  apk: () => Promise<number>
  online: () => boolean
  /** A link came to the app after it opened: only this JavaScript has it. */
  linked: () => boolean
}) {
  /** Whether it restarts, on an update it has not tried. */
  async function restart(id: string) {
    if ((await kept.read()).tried === id) return false
    await kept.write({ tried: id })
    await updates.restart()
    return true
  }

  /** The start's check ended, or its update is here. */
  const found = () =>
    new Promise<string | undefined>((resolve) => {
      let stop: (() => void) | undefined
      const look = () => {
        const { looking, waiting } = updates.state()
        if (looking && !waiting) return
        stop?.()
        resolve(waiting)
      }
      stop = updates.listen(look)
      look()
    })

  /** Whether it is restarting, and her pages must not open. */
  async function first(over: () => boolean) {
    const code = String(await apk())
    if ((await kept.read()).apk === code) return false
    await kept.write({ apk: code })
    if (!online()) return false
    const id = await found()
    return !!id && !over() && !linked() && restart(id)
  }

  return {
    /** Ends when her pages may open: at once for an APK that ran before, and
     * after `limit` at most. */
    opening(limit: number) {
      let over = false
      return new Promise<void>((resolve) => {
        const open = () => {
          over = true
          clearTimeout(timer)
          resolve()
        }
        const timer = setTimeout(open, limit)
        first(() => over).then((restarting) => restarting || open(), open)
      })
    },
    /** She came back to the app. Whether it restarts. `safe`: nothing would
     * be lost now. */
    async cameBack({ safe }: { safe: () => Promise<boolean> }) {
      const { waiting } = updates.state()
      if (fromOutside() || !waiting) return false
      try {
        return (await safe()) && !linked() && (await restart(waiting))
      } catch {
        return false
      }
    },
  }
}
