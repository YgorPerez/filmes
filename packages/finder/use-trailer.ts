import { useEffect, useEffectEvent, useState } from 'react'
import {
  TRAILER_GIVE_UP_MS,
  TRAILER_SETTLE_MS,
  TRAILER_STILL_MS,
  trailerHeard,
} from './trailer.ts'

/** Tells `done` after `ms`, and returns the way to stop. */
export type Wait = (done: () => void, ms: number) => () => void

const wait: Wait = (done, ms) => {
  const timer = setTimeout(done, ms)
  return () => clearTimeout(timer)
}

type Phase = 'still' | 'loading' | 'settling' | 'playing' | 'failed'

/** What each phase that ends by itself turns into, and when. */
const NEXT = {
  still: ['loading', TRAILER_STILL_MS],
  loading: ['failed', TRAILER_GIVE_UP_MS],
  settling: ['playing', TRAILER_SETTLE_MS],
} as const

/** The life of the hero's trailer (#2971), on the site and the TV: the still
 * for a moment, the player unseen until it plays with nothing of its own over
 * the picture, then in view. One that fails is gone for as long as this is
 * mounted: the still stays, and nothing says so. */
export function useTrailer({
  asked = false,
  rested = wait,
  changed,
}: {
  /** She asked for it: no still moment. */
  asked?: boolean
  /** Waits for the still moment, where she can move in it. */
  rested?: Wait
  changed: (phase: 'playing' | 'failed') => void
}) {
  const [phase, go] = useState<Phase>(asked ? 'loading' : 'still')
  function enter(next: Phase) {
    go(next)
    if (next === 'playing' || next === 'failed') changed(next)
  }
  const waited = useEffectEvent(enter)
  const rest = useEffectEvent(rested)
  useEffect(() => {
    if (phase === 'playing' || phase === 'failed') return
    const [next, after] = NEXT[phase]
    const done = () => waited(next)
    return phase === 'still' ? rest(done, after) : wait(done, after)
  }, [phase])
  return {
    /** The player is in the page. */
    mounted: phase !== 'still' && phase !== 'failed',
    visible: phase === 'playing',
    /** Takes each message of the player. */
    hear: (message: unknown) => {
      const heard = trailerHeard(message)
      if (heard === 'failed' && phase !== 'failed') enter('failed')
      if (heard === 'playing' && phase === 'loading') enter('settling')
    },
  }
}
