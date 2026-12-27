import { useEffect, useState } from 'react'
import { castContext, hasDevice, type CastContext } from './cast-sender'

/** Google's sender for `receiver`, and whether there is a device to cast to.
 * The context is undefined while it loads, and null in a browser that does
 * not cast. */
export function useCastDevice(receiver: string | undefined) {
  const [context, setContext] = useState<CastContext | null>()
  const [device, setDevice] = useState(false)
  useEffect(() => {
    if (!receiver) return
    const shut = new AbortController()
    void castContext(receiver).then((found) => {
      if (!shut.signal.aborted) setContext(found ?? null)
    })
    return () => shut.abort()
  }, [receiver])
  useEffect(() => {
    if (!context) return
    const changed = () => setDevice(hasDevice(context))
    changed()
    context.addEventListener('caststatechanged', changed)
    return () => context.removeEventListener('caststatechanged', changed)
  }, [context])
  return { context, device }
}
