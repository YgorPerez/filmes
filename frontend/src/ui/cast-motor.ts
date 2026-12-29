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

type Phase = 'ready' | 'grant' | 'motor'

class MotorFailure extends Error {
  constructor(
    readonly kind: 'http' | 'invalid' | 'unavailable',
    readonly status?: number,
  ) {
    super(kind)
  }
}

function report(phase: Phase, error: unknown) {
  const kind =
    error instanceof MotorFailure
      ? error.kind
      : error instanceof SyntaxError
        ? 'invalid'
        : error instanceof DOMException && error.name === 'TimeoutError'
          ? 'timeout'
          : 'transport'
  castFailed(phase === 'grant' ? 'grant' : 'message', {
    reason: phase + '_' + kind,
    status: error instanceof MotorFailure ? error.status : undefined,
  })
}

function checked(response: Response) {
  if (!response.ok) throw new MotorFailure('http', response.status)
  return response
}

async function lookup(motor: string, selection: object, signal: AbortSignal) {
  const reply = await siteFetch('/api/tv/transmissao', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ motor, ...selection }),
    signal,
  })
  const body = (await checked(reply).json()) as {
    ticket?: string
    active?: boolean
  }
  if ('check' in selection) {
    if (body?.active !== true) throw new MotorFailure('invalid')
    return
  }
  if (typeof body?.ticket !== 'string' || !body.ticket)
    throw new MotorFailure('invalid')
  return body.ticket
}

async function ready(signal: AbortSignal) {
  const status = await fetch(LOCAL, { signal, cache: 'no-store' })
  const motor = (await checked(status).json()) as {
    service: string
    ready: boolean
    cast: boolean
  }
  if (motor?.service !== 'filmes-motor' || typeof motor.ready !== 'boolean')
    throw new MotorFailure('invalid')
  if (!motor.ready || motor.cast !== true) throw new MotorFailure('unavailable')
}

function renewGrant(code: string, media: string, stop: AbortController) {
  return setInterval(() => {
    void lookup(code, { media, check: true }, AbortSignal.timeout(5000)).catch(
      (error: unknown) => {
        if (stop.signal.aborted) return
        report('grant', error)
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

async function motorInfo(response: Response) {
  const info = (await response.json()) as MotorReply['info']
  if (!info || !Number.isFinite(info.duration) || info.duration <= 0)
    throw new MotorFailure('invalid')
  if (!validAudio(info.audio)) throw new MotorFailure('invalid')
  return info
}

function validAudio(audio: NonNullable<MotorReply['info']>['audio']) {
  return (
    Array.isArray(audio) &&
    audio.length > 0 &&
    audio.every(
      (a) => typeof a?.track === 'string' && typeof a.language === 'string',
    )
  )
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
    let phase: Phase = 'ready'
    signal.addEventListener('abort', () => {
      if (signal.reason?.name === 'TimeoutError') report(phase, signal.reason)
    })
    try {
      await ready(signal)
      phase = 'grant'
      const ticket = await lookup(code, { media, track, at }, signal)
      phase = 'motor'
      const response = await fetch(LOCAL + '/cast', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        signal,
        body: JSON.stringify({ ticket }),
      })
      checked(response)
      if (track === undefined) {
        const info = await motorInfo(response)
        if (!signal.aborted) await send({ ...reply, info })
        return
      }
      if (!response.body) throw new MotorFailure('invalid')
      renew = renewGrant(code, media, stop)
      await reader.pipe(response, reply, send)
    } catch (error) {
      if (!signal.aborted) {
        report(phase, error)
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
      else
        reader?.stop.abort(
          message.timeout ? new DOMException('', 'TimeoutError') : undefined,
        )
    },
    close: () => {
      for (const { stop } of readers.values()) stop.abort()
    },
  }
}
