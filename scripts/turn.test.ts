import { once } from 'node:events'
import { createServer, type AddressInfo } from 'node:net'
import { expect, it } from 'vite-plus/test'
import { takeTurn } from './turn.ts'

/** A port no one has. */
async function freePort() {
  const server = createServer().listen(0, '127.0.0.1')
  await once(server, 'listening')
  const { port } = server.address() as AddressInfo
  server.close()
  await once(server, 'close')
  return port
}

it('a second run waits until the first lets its turn go', async () => {
  const ports = [await freePort()]
  const order: string[] = []
  const release = await takeTurn(ports, () => order.push('first waits'))
  const { promise: waiting, resolve: onWait } = Promise.withResolvers<void>()
  const second = takeTurn(ports, onWait).then((done) => {
    order.push('second runs')
    done()
  })
  await waiting
  order.push('first ends')
  release()
  await second
  expect(order).toEqual(['first ends', 'second runs'])
})

it('two turns run side by side', async () => {
  const ports = [await freePort(), await freePort()]
  let waits = 0
  const first = await takeTurn(ports, () => waits++)
  const second = await takeTurn(ports, () => waits++)
  expect(waits).toBe(0)
  first()
  second()
})
