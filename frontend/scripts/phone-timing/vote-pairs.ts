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
import { builds, gestureHistory } from './gestures'
import { nameOf, type Turn, voteTurns } from './plan'

function requireEvidence(ok: unknown): asserts ok {
  if (!ok) throw new Error('Incomplete or inconsistent vote pair evidence')
}
type Row = Record<string, unknown>
function isRecord(value: unknown): value is Row {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseRow(line: string) {
  const row = JSON.parse(line)
  requireEvidence(isRecord(row) && typeof row.name === 'string')
  return row
}

function finite<K extends string>(
  value: unknown,
  ...keys: K[]
): value is Row & Record<K, number> {
  return isRecord(value) && keys.every((key) => Number.isFinite(value[key]))
}

function edge(value: unknown) {
  requireEvidence(finite(value, 'start', 'deadline', 'wake', 'sent', 'ack'))
  const { start, deadline, wake, sent, ack, rejected } = value
  requireEvidence(
    rejected === null &&
      start <= deadline &&
      start <= wake &&
      wake <= sent &&
      sent <= ack,
  )
  return value
}

function verifyClock({ host, document: d }: Row, first: number | null) {
  requireEvidence(finite(host, 'pointReturned') && host.pointReturned >= 0)
  requireEvidence(
    finite(
      d,
      'down',
      'up',
      'click',
      'due',
      'late',
      'sinceReady',
      'downCapture',
      'upCapture',
      'clickCapture',
    ),
  )
  requireEvidence(
    d.down <= d.up &&
      d.up <= d.click &&
      d.hold === d.up - d.down &&
      d.late === d.down - d.due &&
      (first === null
        ? d.interval === null && Math.abs(d.sinceReady - 500 - d.late) < 0.001
        : d.interval === d.down - first && d.due === first + 2000),
  )
  const down = edge(host.down)
  const up = edge(host.up)
  requireEvidence(
    host.pointReturned <= down.start &&
      down.sent <= up.start &&
      up.deadline === up.start + 50,
  )
  return d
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
  const { troubles } = take('found')
  requireEvidence(Array.isArray(troubles) && troubles.length === 0)
  boundary('begin')
  let first: number | null = null
  let ready = 0
  let invalid = false
  for (const position of [1, 2]) {
    const v = sample('vote')
    requireEvidence(
      v.position === position &&
        isRecord(v.touch) &&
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
    requireEvidence(
      typeof check.action === 'string' && turn.flow === 'vote-' + check.action,
    )
    const clock = verifyClock(check, first)
    const { down } = clock
    if (first === null) {
      first = down
      ready = down - clock.sinceReady
    } else requireEvidence(Math.abs(clock.sinceReady - (down - ready)) < 0.001)
    requireEvidence(Math.abs(clock.late) > 100 === invalid)
    if (invalid) {
      requireEvidence(
        check.stage === 'result-' + position &&
          check.reason === 'cadence' &&
          check.deckVerified === true,
      )
      break
    }
    requireEvidence(
      check.late === clock.late &&
        check.age === down &&
        check.interval === clock.interval &&
        check.sinceReady === clock.sinceReady &&
        check.position === position &&
        check.taken === v.taken &&
        check.landed === v.landed,
    )
  }
  if (!invalid) requireEvidence(sample('vote-reload').kept === 2)
  sample('launch')
  const end = boundary(invalid ? 'failed' : 'done')
  requireEvidence(
    Array.isArray(end.troubles) &&
      end.troubles.length === 0 &&
      end.error === (invalid ? 'Vote check failed' : undefined),
  )
  take('phone')
  return { used: at, invalid }
}

const digest = (data: string) => createHash('sha256').update(data).digest('hex')
const sequence = voteTurns().flat()
type Builds = string | { auto: string; manipulation: string }

function policyOf(turn: Turn) {
  return turn.flow === 'vote-auto'
    ? ('auto' as const)
    : ('manipulation' as const)
}

function expectedBuild(builds: Builds, turn: Turn) {
  if (typeof builds === 'string') return builds
  return builds[policyOf(turn)]
}

function history(log: string, build: Builds) {
  requireEvidence(!log || log.endsWith('\n'))
  const rows: Row[] = log ? log.slice(0, -1).split('\n').map(parseRow) : []
  const arms = []
  const outcomes: string[] = []
  let cursor = 0
  while (rows.length) {
    const turn = sequence[cursor++]
    requireEvidence(turn)
    const selected = expectedBuild(build, turn)
    const { used, invalid } = inspect(rows, turn, selected)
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
      ...(typeof build !== 'string' && { build: selected }),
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
  build: Builds,
  mode: 'start' | 'next' | 'clean',
  token?: string,
  current?: string,
  gestures = false,
) {
  const inspectLog = (text: string) =>
    gestures ? gestureHistory(text) : history(text, build)
  const built = typeof build !== 'string'
  if (gestures)
    requireEvidence(
      built &&
        build.auto === builds.auto &&
        build.manipulation === builds.manipulation,
    )
  if (built) {
    const sha = /^[a-f0-9]{40}$/u
    requireEvidence(
      sha.test(build.auto) &&
        sha.test(build.manipulation) &&
        build.auto !== build.manipulation,
    )
  }
  const checkpoint = file + '.pairs'
  const lock = checkpoint + '.lock'
  writeFileSync(lock, '', { flag: 'wx' })
  try {
    const log = existsSync(file) ? readFileSync(file, 'utf8') : ''
    const before = inspectLog(log)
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
        version: gestures ? 3 : built ? 2 : 1,
        machine: hostname(),
        build,
        sha256: digest(text),
        clean,
        active,
        ...inspectLog(text),
      })
    function save(text: string, clean: boolean, active: string | null = null) {
      const data = state(text, clean, active)
      const tmp = checkpoint + '.tmp'
      writeFileSync(tmp, data, { flag: 'wx', flush: true })
      renameSync(tmp, checkpoint)
    }
    if (mode === 'start') {
      requireEvidence(!existsSync(file) && !existsSync(checkpoint))
    } else {
      requireEvidence(
        log && readFileSync(checkpoint, 'utf8') === state(log, mode === 'next'),
      )
    }
    if (mode === 'clean') {
      if (built)
        requireEvidence(current && current === before.arms.at(-1)?.build)
      requireEvidence(token === digest(log))
      save(log, true)
      return null
    }
    const turn = before.next
    requireEvidence(turn)
    const selected = expectedBuild(build, turn)
    if (built) requireEvidence(current === selected)
    if (mode === 'start') writeFileSync(file, '', { flag: 'wx' })
    save(log, false, nameOf(turn))
    writeFileSync(file + '.' + nameOf(turn), '', { flag: 'wx' })
    return {
      turn,
      identity: 'identity' in before ? before.identity : undefined,
      build: selected,
      policy: built ? policyOf(turn) : undefined,
      nonce: randomUUID().slice(0, 12),
      finish() {
        requireEvidence(
          readFileSync(checkpoint, 'utf8') === state(log, false, nameOf(turn)),
        )
        const after = readFileSync(file, 'utf8')
        requireEvidence(
          after.startsWith(log) &&
            inspectLog(after).arms.length === before.arms.length + 1,
        )
        save(after, false)
        return digest(after)
      },
    }
  } finally {
    unlinkSync(lock)
  }
}
