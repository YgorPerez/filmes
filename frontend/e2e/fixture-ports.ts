// The two addresses of the manual fixture (`finder-fixture.ts`). The app of the
// fixture calls the site at `localhost:5182` and its clips at
// `localhost:5181`, whatever this machine has on those ports: `adb reverse`
// takes them to the ports the servers listen on here. So every address in an
// answer has the device's ports, and only what this process asks for, and what
// a browser of this machine sees, has the ones of this machine.
import { setDefaultResultOrder } from 'node:dns'
import { once } from 'node:events'
import { Server, type IncomingMessage, type ServerResponse } from 'node:http'
import { connect, createServer } from 'node:net'

// `adb reverse` calls 127.0.0.1, and on Windows `localhost` may be ::1 first.
setDefaultResultOrder('ipv4first')

const chosen = (name: string, port: number) => {
  const here = Number(process.env[name] || port)
  if (!Number.isInteger(here) || here < 1 || here > 65_535)
    stop(`${name} is not a port: ${process.env[name]}`)
  return { name, here, device: port }
}
export const SITE = chosen('FINDER_FIXTURE_PORT', 5182)
export const GOOGLE = chosen('FINDER_FIXTURE_GOOGLE_PORT', 5181)
const moved = [SITE, GOOGLE].filter(({ here, device }) => here !== device)

function stop(why: string): never {
  console.error(`The fixture did not start: ${why}.`)
  process.exit(1)
}

/** Whether something answers there, on any address `localhost` stands for: on
 * Windows a port taken on every address can still be listened on at one. */
async function answers(port: number, host: string) {
  const socket = connect({ port, host })
  try {
    await once(socket, 'connect')
    return true
  } catch {
    // Refused, or no such address here: nobody is there.
    return false
  } finally {
    socket.destroy()
  }
}

async function taken(port: number) {
  if ((await answers(port, '127.0.0.1')) || (await answers(port, '::1')))
    return true
  const probe = createServer()
  try {
    probe.listen({ port, host: '127.0.0.1', exclusive: true })
    await once(probe, 'listening')
    return false
  } catch {
    // Whatever refuses it here refuses the server too.
    return true
  } finally {
    probe.close()
  }
}

/** Ends the process when a port is taken: it neither stops who has it nor takes
 * another one. */
export async function freePortsOrStop() {
  if (SITE.here === GOOGLE.here) stop(`both servers have the port ${SITE.here}`)
  for (const { name, here } of [SITE, GOOGLE])
    if (await taken(here))
      stop(`the port ${here} is taken. ${name} chooses another one`)
}

const toHere = (address: string) =>
  moved.reduce(
    (text, { here, device }) =>
      text.replace(
        new RegExp(`(localhost(?::|%3A))${device}(?!\\d)`, 'gi'),
        `$1${here}`,
      ),
    address,
  )

/** What this process asks of the fake Google goes to where it listens. */
export function reachGoogle() {
  if (GOOGLE.here === GOOGLE.device) return
  const real = globalThis.fetch
  const device = `http://localhost:${GOOGLE.device}`
  globalThis.fetch = (input, init) => {
    const address = input instanceof Request ? input.url : String(input)
    if (new URL(address).origin !== device) return real(input, init)
    const here = address.replace(device, `http://localhost:${GOOGLE.here}`)
    return real(
      input instanceof Request ? new Request(here, input) : here,
      init,
    )
  }
}

/** Gives the request of a browser here the address the site knows itself by,
 * and says whether it is one. */
function fromThisMachine({ rawHeaders }: IncomingMessage) {
  const here = `localhost:${SITE.here}`
  const at = rawHeaders.findIndex(
    (name, i) => i % 2 === 0 && name.toLowerCase() === 'host',
  )
  if (rawHeaders[at + 1] !== here) return false
  for (let i = 0; i < rawHeaders.length; i += 2)
    if (['host', 'origin', 'referer'].includes(rawHeaders[i]!.toLowerCase()))
      rawHeaders[i + 1] = rawHeaders[i + 1]!.replace(
        here,
        `localhost:${SITE.device}`,
      )
  return true
}

/** The same value with the addresses of this machine, however Node takes
 * headers: one by one, in an object or in a list. */
const headersHere = (value: unknown): unknown => {
  if (typeof value === 'string')
    return /^https?:\/\/localhost:/.test(value) ? toHere(value) : value
  if (Array.isArray(value)) return value.map(headersHere)
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value).map(([name, one]) => [name, headersHere(one)]),
    )
  return value
}

/** A browser of this machine opens the site where it listens, to sign in and to
 * approve a TV: its requests come in with the site's own address, and the
 * redirects go out with the one it can follow. */
export function answerThisMachine() {
  if (!moved.length) return
  const emit = Server.prototype.emit
  Server.prototype.emit = function (this: Server, event, ...rest: unknown[]) {
    const bound = this.address()
    const ours = typeof bound === 'object' && bound?.port === SITE.here
    if (ours && (event === 'request' || event === 'upgrade')) {
      const [request, response] = rest as [IncomingMessage, ServerResponse]
      if (fromThisMachine(request) && event === 'request') {
        const { setHeader, writeHead } = response
        response.setHeader = (name, value) =>
          setHeader.call(response, name, headersHere(value) as typeof value)
        response.writeHead = ((...head: unknown[]) =>
          writeHead.apply(
            response,
            head.map(headersHere) as Parameters<typeof writeHead>,
          )) as typeof writeHead
      }
    }
    return emit.call(this, event, ...rest)
  } as typeof emit
}
