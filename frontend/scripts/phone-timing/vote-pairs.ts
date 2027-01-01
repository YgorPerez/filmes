import { createHash, randomUUID } from 'node:crypto'
import {
  existsSync,
  readFileSync,
  readdirSync,
  renameSync,
  writeFileSync,
  unlinkSync,
  lstatSync,
} from 'node:fs'
import { basename, dirname } from 'node:path'
import { hostname } from 'node:os'
import { nameOf, type Turn, voteTurns } from './plan'
import type { VoteClock, voteTimes } from '../vote-timing'

function requireEvidence(ok: unknown): asserts ok {
  if (!ok) throw new Error('Incomplete or inconsistent vote pair evidence')
}
type Row = {
  name: string
  build: string
  launch: string
  attempt: number
  flow: string
  round: string
  troubles: unknown[]
  late: number
  age: number
  interval: number | null
  sinceReady: number
  position: number
  action: string
  touch: { tap: number; scale: number }
  strayed: number
  already: boolean
  taken: number
  landed: number
  document: ReturnType<typeof voteTimes>
  host: ReturnType<VoteClock['snapshot']>
  stage: string
  reason: string
  deckVerified: boolean
  kept: number
  error?: string
}
function verifyClock({ host, document: d }: Row, first: number | null) {
  requireEvidence(
    host.pointReturned !== null &&
      host.pointReturned >= 0 &&
      Number.isFinite(host.pointReturned) &&
      d.down !== null &&
      d.up !== null &&
      d.click !== null &&
      d.late !== null,
  )
  requireEvidence(
    [
      d.down,
      d.up,
      d.click,
      d.due,
      d.late,
      d.sinceReady,
      d.downCapture,
      d.upCapture,
      d.clickCapture,
    ].every(Number.isFinite) &&
      d.down <= d.up &&
      d.up <= d.click &&
      d.hold === d.up - d.down &&
      d.late === d.down - d.due &&
      (first === null
        ? d.interval === null && Math.abs(d.sinceReady! - 500 - d.late) < 0.001
        : d.interval === d.down - first && d.due === first + 2000),
  )
  for (const edge of [host.down, host.up]) {
    const { start, deadline, wake, sent, ack, rejected } = edge
    requireEvidence(
      [start, deadline, wake, sent, ack].every(Number.isFinite) &&
        rejected === null &&
        start! <= deadline! &&
        start! <= wake! &&
        wake! <= sent! &&
        sent! <= ack!,
    )
  }
  requireEvidence(
    host.pointReturned <= host.down.start! &&
      host.down.sent! <= host.up.start! &&
      host.up.deadline === host.up.start! + 50,
  )
  return d.down
}

function inspect(rows: Row[], turn: Turn, build: string) {
  let at = 0
  function take(name: string) {
    const row = rows[at++]
    requireEvidence(row?.name === name)
    return row
  }
  function sample(name: string) {
    const row = take(name)
    requireEvidence(
      row.build === build &&
        row.flow === turn.flow &&
        row.round === 'slow-' + turn.turn,
    )
    return row
  }
  function boundary(name: string) {
    const row = take(name)
    requireEvidence(
      row.build === build && row.launch === nameOf(turn) && row.attempt === 0,
    )
    return row
  }
  take('phone')
  take('screen')
  requireEvidence(take('found').troubles.length === 0)
  boundary('begin')
  let first: number | null = null
  let ready = 0
  let invalid = false
  for (const position of [1, 2]) {
    const v = sample('vote')
    requireEvidence(
      v.position === position &&
        v.touch.tap === position &&
        v.touch.scale === 1 &&
        v.strayed === 0 &&
        v.already === false &&
        Number.isFinite(v.taken) &&
        Number.isFinite(v.landed),
    )
    invalid = rows[at]?.name === 'vote-reload'
    if (invalid) requireEvidence(sample('vote-reload').kept === position)
    const check = sample(invalid ? 'vote-invalid' : 'vote-check')
    requireEvidence(turn.flow === 'vote-' + check.action)
    const down = verifyClock(check, first)
    if (first === null) {
      first = down
      ready = down - check.document.sinceReady!
    } else
      requireEvidence(
        Math.abs(check.document.sinceReady! - (down - ready)) < 0.001,
      )
    requireEvidence(Math.abs(check.document.late!) > 100 === invalid)
    if (invalid) {
      requireEvidence(
        check.stage === 'result-' + position &&
          check.reason === 'cadence' &&
          check.deckVerified === true,
      )
      break
    }
    requireEvidence(
      check.late === check.document.late &&
        check.age === down &&
        check.interval === check.document.interval &&
        check.sinceReady === check.document.sinceReady &&
        check.position === position &&
        check.taken === v.taken &&
        check.landed === v.landed,
    )
  }
  if (!invalid) requireEvidence(sample('vote-reload').kept === 2)
  sample('launch')
  const end = boundary(invalid ? 'failed' : 'done')
  requireEvidence(
    end.troubles.length === 0 &&
      end.error === (invalid ? 'Vote check failed' : undefined),
  )
  take('phone')
  return { used: at, invalid }
}

const digest = (data: string) => createHash('sha256').update(data).digest('hex')
const sequence = voteTurns().flat()
function history(log: string, build: string) {
  requireEvidence(!log || log.endsWith('\n'))
  const rows: Row[] = log
    ? log
        .slice(0, -1)
        .split('\n')
        .map((line) => JSON.parse(line))
    : []
  const arms = []
  const outcomes: string[] = []
  let cursor = 0
  while (rows.length) {
    const turn = sequence[cursor++]
    requireEvidence(turn)
    const { used, invalid } = inspect(rows, turn, build)
    rows.splice(0, used)
    const skip =
      invalid && cursor % 2 === 1 ? nameOf(sequence[cursor++]!) : null
    outcomes[turn.turn] = invalid
      ? 'invalid'
      : cursor % 2
        ? 'pending'
        : 'complete'
    arms.push({
      launch: nameOf(turn),
      pair: turn.turn,
      status: invalid ? 'invalid' : 'complete',
      skip,
    })
  }
  return { arms, outcomes, next: sequence[cursor] ?? null }
}

// A crash leaves the lock, a marker or a log mismatch. None authorizes replay.
// The keeper confirms cleanup separately, bound to this exact log digest.
export function pairs(
  file: string,
  build: string,
  mode: 'start' | 'next' | 'clean',
  token?: string,
) {
  const checkpoint = file + '.pairs'
  const lock = checkpoint + '.lock'
  writeFileSync(lock, '', { flag: 'wx' })
  try {
    const log = existsSync(file) ? readFileSync(file, 'utf8') : ''
    const before = history(log, build)
    const markers = readdirSync(dirname(file)).filter((x) =>
      x.startsWith(basename(file) + '.vote-'),
    )
    requireEvidence(
      markers.length === before.arms.length &&
        before.arms.every(({ launch }) => {
          const marker = lstatSync(file + '.' + launch)
          return marker.isFile() && marker.size === 0
        }),
    )
    const state = (
      text: string,
      clean: boolean,
      active: string | null = null,
    ) =>
      JSON.stringify({
        version: 1,
        machine: hostname(),
        build,
        sha256: digest(text),
        clean,
        active,
        ...history(text, build),
      })
    function save(text: string, clean: boolean, active: string | null = null) {
      const data = state(text, clean, active)
      const tmp = checkpoint + '.tmp'
      writeFileSync(tmp, data, { flag: 'wx', flush: true })
      renameSync(tmp, checkpoint)
    }
    if (mode === 'start') {
      requireEvidence(!existsSync(file) && !existsSync(checkpoint))
      writeFileSync(file, '', { flag: 'wx' })
    } else {
      requireEvidence(
        log && readFileSync(checkpoint, 'utf8') === state(log, mode === 'next'),
      )
    }
    if (mode === 'clean') {
      requireEvidence(token === digest(log))
      save(log, true)
      return null
    }
    const turn = before.next
    requireEvidence(turn)
    save(log, false, nameOf(turn))
    writeFileSync(file + '.' + nameOf(turn), '', { flag: 'wx' })
    return {
      turn,
      nonce: randomUUID().slice(0, 12),
      finish() {
        requireEvidence(
          readFileSync(checkpoint, 'utf8') === state(log, false, nameOf(turn)),
        )
        const after = readFileSync(file, 'utf8')
        requireEvidence(
          after.startsWith(log) &&
            history(after, build).arms.length === before.arms.length + 1,
        )
        save(after, false)
        return digest(after)
      },
    }
  } finally {
    unlinkSync(lock)
  }
}
