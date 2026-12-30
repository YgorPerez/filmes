import type { MotorReply, MotorRequest } from '#/content/cast'
import { playId } from './request'
export type MotorRead = (
  track: string,
  at: number,
  signal: AbortSignal,
) => Promise<Response>
export type MotorProbe = (
  media: string,
  signal?: AbortSignal,
) => Promise<
  { info: NonNullable<MotorReply['info']>; read: MotorRead } | undefined
>

export function motorReceiver(send: (message: MotorRequest) => void) {
  let closed = false
  const pending = new Map<string, (reply: MotorReply) => void>()
  function finish(id: string, timeout = false) {
    if (pending.delete(id))
      send({ type: 'motor', id, ...(timeout && { timeout }) })
  }
  function read(media: string, track: string, at: number, signal: AbortSignal) {
    if (closed || signal.aborted)
      return Promise.reject(new TypeError('cancelled'))
    const id = playId()
    const request = { id, type: 'motor' } as const
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        const cancel = () => {
          finish(id)
          controller.error(new TypeError('cancelled'))
        }
        signal.addEventListener('abort', cancel, { once: true })
        pending.set(id, ({ data, done }) => {
          if (data !== undefined) {
            const chunk = atob(data)
            controller.enqueue(Uint8Array.from(chunk, (c) => c.charCodeAt(0)))
            return
          }
          signal.removeEventListener('abort', cancel)
          pending.delete(id)
          if (done) controller.close()
          else controller.error(new TypeError('motor'))
        })
        send({ ...request, media, track, at })
      },
      pull() {
        if (pending.has(id)) send({ ...request, more: true })
      },
      cancel() {
        finish(id)
      },
    })
    return Promise.resolve(new Response(body))
  }
  const probe: MotorProbe = (media, signal) =>
    new Promise((resolve) => {
      if (closed || signal?.aborted) return resolve(undefined)
      const id = playId()
      const cancel = () => complete()
      const timer = setTimeout(() => complete(undefined, true), 7000)
      function complete(info?: MotorReply['info'], timeout = false) {
        clearTimeout(timer)
        signal?.removeEventListener('abort', cancel)
        finish(id, timeout)
        resolve(
          info
            ? { info, read: (track, at, stop) => read(media, track, at, stop) }
            : undefined,
        )
      }
      signal?.addEventListener('abort', cancel, { once: true })
      pending.set(id, ({ info }) => complete(info))
      send({ id, type: 'motor', media })
    })
  return {
    probe,
    hear: (reply: MotorReply) => pending.get(reply.id)?.(reply),
    close: () => {
      closed = true
      for (const [id, heard] of pending) heard({ type: 'motorReply', id })
    },
  }
}
