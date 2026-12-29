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

/** One credit per consumed chunk. Aborting the local fetch also stops
 * ffmpeg when the session ends, even with a full receiver buffer. */
export function castMotor(session: CastSession, code: string) {
  const readers = new Map<string, Reader>()
  const send = (reply: MotorReply) => session.sendMessage(CAST_CHANNEL, reply)
  async function open({ id, media, track, at }: MotorRequest) {
    if (!media || !VALID.test(media) || readers.size >= 4 || readers.has(id))
      return
    const stop = new AbortController()
    const { signal } = stop
    let credit = 12
    let wake: (() => void) | undefined
    const resume = () => {
      credit = Math.min(12, credit + 1)
      wake?.()
    }
    readers.set(id, { stop, resume })
    signal.addEventListener('abort', () => wake?.())
    const reply = { type: 'motorReply', id } as const
    let renew: ReturnType<typeof setInterval> | undefined
    try {
      const status = await fetch(LOCAL, { signal, cache: 'no-store' })
      const motor = (await status.json()) as {
        service: string
        ready: boolean
        cast: boolean
      }
      if (
        !status.ok ||
        motor.service !== 'filmes-motor' ||
        !motor.ready ||
        motor.cast !== true
      )
        return await send(reply)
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
      renew = setInterval(() => {
        void lookup(
          code,
          { media, check: true },
          AbortSignal.timeout(5000),
        ).catch(() => {
          castFailed('grant', { reason: 'no_answer' })
          stop.abort()
        })
      }, 15000)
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
      if (message.media) void open(message)
      else if (message.more) reader?.resume()
      else reader?.stop.abort()
    },
    close: () => {
      for (const { stop } of readers.values()) stop.abort()
    },
  }
}
