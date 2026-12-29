import { MOTOR_PORT } from '@filmes/finder/local-service'
import { siteFetch } from '@filmes/finder/web-profile'
import {
  CAST_CHANNEL,
  type MotorRequest,
  type MotorReply,
} from '#/content/cast'
import { castFailed, type CastSession } from './cast-sender'

const LOCAL = 'http://127.0.0.1:' + MOTOR_PORT + '/filmes'
// 48 KiB after base64, comfortably below the Cast transport's 64 KiB.
const CHUNK = 36 * 1024
const VALID = /^[\w-]{43}$/
type Reader = { stop: AbortController; resume: () => void }

async function lookup(motor: string, selection: object, signal: AbortSignal) {
  const reply = await siteFetch('/api/tv/transmissao', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ motor, ...selection }),
    signal,
  })
  if (!reply.ok) throw new Error('grant')
  return ((await reply.json()) as { ticket: string }).ticket
}

async function ready(signal: AbortSignal) {
  const status = await fetch(LOCAL, { signal, cache: 'no-store' })
  const motor = (await status.json()) as {
    service: string
    ready: boolean
    cast: boolean
  }
  return (
    status.ok &&
    motor.service === 'filmes-motor' &&
    motor.ready &&
    motor.cast === true
  )
}

function renewGrant(code: string, media: string, stop: AbortController) {
  return setInterval(() => {
    void lookup(code, { media, check: true }, AbortSignal.timeout(5000)).catch(
      () => {
        castFailed('grant', { reason: 'no_answer' })
        stop.abort()
      },
    )
  }, 15000)
}

/** One credit per consumed chunk. Aborting the local fetch also stops
 * ffmpeg when the session ends, even with a full receiver buffer. */
function streamReader(stop: AbortController) {
  const { signal } = stop
  let credit = 12
  let wake: (() => void) | undefined
  const resume = () => {
    credit = Math.min(12, credit + 1)
    wake?.()
  }
  signal.addEventListener('abort', () => wake?.())
  async function pipe(
    response: Response,
    reply: MotorReply,
    send: (reply: MotorReply) => Promise<unknown>,
  ) {
    const stream = response.body!.getReader()
    while (!signal.aborted) {
      const { value, done } = await stream.read()
      if (done) {
        if (!signal.aborted) await send({ ...reply, done: true })
        return
      }
      for (let i = 0; i < value.length; i += CHUNK) {
        if (!credit)
          await new Promise<void>((resolve) => {
            wake = resolve
          })
        if (signal.aborted) return
        credit--
        await send({
          ...reply,
          data: btoa(String.fromCharCode(...value.subarray(i, i + CHUNK))),
        })
      }
    }
  }
  return { stop, resume, pipe }
}

export function castMotor(session: CastSession, code: string) {
  const readers = new Map<string, Reader>()
  const send = (reply: MotorReply) => session.sendMessage(CAST_CHANNEL, reply)
  async function open({ id, track, at }: MotorRequest, media: string) {
    const stop = new AbortController()
    const { signal } = stop
    const reader = streamReader(stop)
    readers.set(id, reader)
    const reply = { type: 'motorReply', id } as const
    let renew: ReturnType<typeof setInterval> | undefined
    try {
      if (!(await ready(signal))) return await send(reply)
      const ticket = await lookup(code, { media, track, at }, signal)
      const response = await fetch(LOCAL + '/cast', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        signal,
        body: JSON.stringify({ ticket }),
      })
      if (!response.ok) throw new Error('motor')
      if (track === undefined) {
        const info = (await response.json()) as MotorReply['info']
        if (!signal.aborted) await send({ ...reply, info })
        return
      }
      renew = renewGrant(code, media, stop)
      await reader.pipe(response, reply, send)
    } catch {
      if (!signal.aborted) {
        castFailed('message', { reason: 'no_answer' })
        await send(reply).catch(() =>
          castFailed('message', { reason: 'no_answer' }),
        )
      }
    } finally {
      clearInterval(renew)
      readers.delete(id)
      stop.abort()
    }
  }
  return {
    hear: (message: MotorRequest) => {
      if (!/^[a-f0-9]{32}$/.test(message.id)) return
      const reader = readers.get(message.id)
      if (message.media) {
        if (!reader && readers.size < 4 && VALID.test(message.media))
          void open(message, message.media)
      } else if (message.more) reader?.resume()
      else reader?.stop.abort()
    },
    close: () => {
      for (const { stop } of readers.values()) stop.abort()
    },
  }
}
