// A paired device's own connection to `/api/tv/ao-vivo`, by raw sockets: the
// app's native client is not here.
import { pairTv } from '@filmes/engine'
import { engineRun, expect } from './support'

export const household = 'casa-do-bruno'
export async function device(origin: string, target: boolean) {
  const { deviceToken, id } = await engineRun((engine) =>
    engine.run(pairTv(household, target), { owner: 'bruno' }),
  )
  return connectDevice(origin, deviceToken, id)
}
export async function connectDevice(
  origin: string,
  deviceToken: string,
  id: string,
) {
  // Node supports upgrade headers. The DOM constructor types only describe browser protocols.
  const options = { headers: { Authorization: 'Bearer ' + deviceToken } }
  const socket = new WebSocket(
    origin.replace(/^http/, 'ws') + '/api/tv/ao-vivo',
    options as unknown as string[],
  )
  const messages: Record<string, unknown>[] = []
  socket.onmessage = (e) =>
    messages.push(JSON.parse(String(e.data)) as Record<string, unknown>)
  let closed: number | undefined
  socket.addEventListener('close', (e) => {
    closed = e.code
  })
  await new Promise<void>((resolve, reject) => {
    socket.onopen = () => resolve()
    socket.onerror = () => reject(new Error('Upgrade failed'))
  })
  return {
    socket,
    headers: options.headers,
    reconnect: () => connectDevice(origin, deviceToken, id),
    id,
    deviceToken,
    closeCode: () => closed,
    send: (message: object) => socket.send(JSON.stringify(message)),
    async next() {
      await expect.poll(() => messages.length).toBeGreaterThan(0)
      return messages.shift()!
    },
  }
}

export type LiveDevice = Awaited<ReturnType<typeof device>>
