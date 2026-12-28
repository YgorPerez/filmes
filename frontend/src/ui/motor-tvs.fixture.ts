import { MOTOR_PORT } from '@filmes/finder/local-service'
import { openStorage } from './open-storage'
import { act } from '@testing-library/react'

type Frame = Record<string, unknown>

/** The Motor do filmes of this computer, as a page that found it before hears
 * it (packages/pc-service/tvs.go). `other` answers the rest of the page. */
export function fakeMotor(
  other: typeof fetch,
  status: Frame = { tvs: true },
  setups: { id: string; name: string }[] = [],
) {
  openStorage()?.setItem('finder-motor', '1')
  const heard: Frame[] = []
  let out: ReadableStreamDefaultController<Uint8Array> | undefined
  const write = (frame: Frame) =>
    out?.enqueue(new TextEncoder().encode(JSON.stringify(frame) + '\n'))
  const fetcher: typeof fetch = async (input, init) => {
    const url = new URL(input as string, 'https://finder.example')
    if (url.port !== String(MOTOR_PORT)) return other(input, init)
    if (init?.method === 'POST') {
      const { session: _, ...ask } = JSON.parse(init.body as string) as Frame
      heard.push(ask)
      return new Response(null, { status: 204 })
    }
    if (url.pathname === '/filmes') return Response.json(status)
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        out = controller
        write({ type: 'session', session: 's' })
        write({ type: 'setups', tvs: setups })
      },
    })
    // happy-dom's own Response reads the whole body before it gives any.
    return { ok: true, body } as Response
  }
  return {
    fetcher,
    heard: () => heard.splice(0),
    says: (...frames: Frame[]) =>
      act(async () => {
        for (const frame of frames) write(frame)
        await new Promise((read) => setTimeout(read, 5))
      }),
  }
}
