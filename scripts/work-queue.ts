import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { envWithoutHookGit } from './git-env.ts'
import { readFileSync } from 'node:fs'
import {
  parseWorkEvent,
  replayWorkEvents,
  type WorkExport,
} from './work-events.ts'

type Machine = {
  id: string
  account: string
  model: string
  available: boolean
  limit: number
  lanes: number[]
}
type Request = {
  version: 1
  issue: {
    number: number
    state: string
    assignees: { login: string }[]
    issue_dependencies_summary: { blocked_by: number }
  }
  owner: string
  coordinator: string
  account: string
  model: string
  base: string
  branch: string
  machines: Machine[]
  histories: WorkExport[]
  revision?: string
  checkpoint?: string
}

function id(value: string) {
  return (
    typeof value === 'string' &&
    /^[a-zA-Z0-9_-][a-zA-Z0-9._-]{0,63}$/.test(value)
  )
}

function validate(request: Request, command: string) {
  const {
    issue,
    histories,
    machines,
    owner,
    coordinator,
    account,
    model,
    base,
    branch,
  } = request
  const ticket = issue.number
  if (
    request.version !== 1 ||
    !Number.isSafeInteger(ticket) ||
    ticket <= 0 ||
    ![owner, coordinator, account, model].every(id) ||
    typeof base !== 'string' ||
    !/^spec\/[1-9]\d*-[a-z0-9-]+$/.test(base) ||
    typeof branch !== 'string' ||
    !branch.startsWith(`ticket/${ticket}-`) ||
    !/^ticket\/\d+-[a-z0-9-]+$/.test(branch) ||
    !Array.isArray(issue.assignees) ||
    !Array.isArray(machines) ||
    machines.some(
      (m) =>
        !id(m.id) ||
        !Array.isArray(m.lanes) ||
        m.lanes.some((t: number) => !Number.isSafeInteger(t) || t < 0),
    ) ||
    new Set(machines.map((m) => m.id)).size !== machines.length ||
    histories.some((h) => h.version !== 1)
  )
    return { status: 'invalid' }
  if (
    issue.state !== 'open' &&
    !(
      issue.state === 'closed' &&
      ['finish', 'inspect', 'cancel'].includes(command)
    )
  )
    return { status: 'not-ready' }

  if (issue.assignees.some((a) => a.login !== owner)) return { status: 'owned' }
  return undefined
}

function timeline({ histories, issue }: Request) {
  const events = replayWorkEvents(
    histories.map((h) => ({
      version: 1,
      events: h.events.map((e) =>
        parseWorkEvent(String(e.ticket), e.transition, e.reason ?? '', e.at),
      ),
    })),
  )
  return events.filter((e) => e.ticket === issue.number)
}

function latest(request: Request) {
  const events = timeline(request)
  const last = events.at(-1)
  return events.at(-2)?.at === last?.at ? undefined : last
}

function beforeLane(request: Request, current: Claim, command: string) {
  if (
    current.checkpoint !== undefined ||
    !request.machines.some((m) => m.id === current.machine) ||
    request.machines.some((m) => m.lanes.includes(current.ticket))
  )
    return false
  // Recheck the whole attempt on resume. A late export can reveal a lane
  // acquired before the wait, even if it has since been released.
  const resume = command === 'resume'
  const start = resume ? current.attemptAt : current.at
  if (!start) return false
  const events = timeline(request).filter((e) => e.at >= start)
  const [first, next, wait, resumed] = events
  return (
    events.length === (resume ? 4 : 3) &&
    (!resume ||
      (wait.at === current.at &&
        resumed.transition === 'resume' &&
        resumed.at > wait.at)) &&
    first.at === start &&
    next.at > first.at &&
    (first.transition === 'ready' || first.transition === 'resume') &&
    next.transition === 'lane-requested' &&
    wait.at > next.at &&
    wait.transition === 'wait' &&
    (wait.reason === 'machine-capacity' || wait.reason === 'failure')
  )
}

function plan(request: Request, claims: Claim[], resume = false) {
  const { issue, machines, account, model, base, branch } = request
  const ticket = issue.number
  if (issue.issue_dependencies_summary?.blocked_by !== 0)
    return { status: 'dependency' }
  const last = latest(request)
  if (last?.transition !== (resume ? 'resume' : 'ready'))
    return { status: last?.reason ?? 'not-ready' }
  const held = machines.filter((m) => m.lanes.includes(ticket))
  if (held.length && (!resume || held.length > 1)) return { status: 'owned' }
  const match = machines.find(
    (m) =>
      m.available === true &&
      m.account === account &&
      m.model === model &&
      Number.isSafeInteger(m.limit) &&
      (!held.length || held[0] === m) &&
      m.lanes.filter((t) => t !== ticket).length +
        claims.filter(
          (c) =>
            c.state === 'active' &&
            c.ticket !== ticket &&
            c.machine === m.id &&
            !m.lanes.includes(c.ticket),
        ).length <
        m.limit,
  )
  if (!match) return { status: 'machine-capacity' }
  return {
    status: 'planned',
    ticket,
    machine: match.id,
    branch,
    base,
    at: last.at,
  }
}

type Claim = Pick<
  Request,
  'owner' | 'coordinator' | 'account' | 'model' | 'base' | 'branch'
> & {
  ticket: number
  machine: string
  revision: string
  claimedUnassigned?: boolean
  attemptAt?: string
  checkpoint?: string
  state: 'active' | 'paused' | 'finished'
  at: string
}

const ref = 'refs/heads/queue-v1'
class Offline extends Error {
  code: string | number
  constructor(code: string | number) {
    super()
    this.code = code
  }
}

function git(args: string[], input = '') {
  const result = spawnSync('git', args, {
    input,
    encoding: 'utf8',
    windowsHide: true,
    timeout: 15000,
    env: {
      ...envWithoutHookGit(),
      GIT_TERMINAL_PROMPT: '0',
      GIT_AUTHOR_NAME: 'queue',
      GIT_AUTHOR_EMAIL: 'queue@localhost',
      GIT_COMMITTER_NAME: 'queue',
      GIT_COMMITTER_EMAIL: 'queue@localhost',
    },
  })
  if (result.status !== 0)
    throw new Offline(
      result.status ??
        (result.error && 'code' in result.error
          ? String(result.error.code)
          : 'interrupted'),
    )
  return result.stdout.trim()
}

function tip() {
  return git(['ls-remote', '--refs', 'work-queue', ref]).split('\t')[0]
}

function readClaims(head: string): Claim[] {
  if (!head) return []
  git(['fetch', '--no-tags', '--no-write-fetch-head', 'work-queue', head])
  const state = JSON.parse(git(['show', '-s', '--format=%B', head]))
  if (
    state.version !== 1 ||
    !Array.isArray(state.claims) ||
    state.claims.some(
      (c: Claim) =>
        !Number.isSafeInteger(c.ticket) ||
        !id(c.machine) ||
        !id(c.revision) ||
        !['active', 'paused', 'finished'].includes(c.state),
    )
  )
    throw new Error()
  return state.claims
}

function publish(head: string, claims: Claim[]) {
  const tree = git(['mktree'])
  // Cancellation removes the claim and its revision. Give every write its own
  // identity so Git cannot accept a competing push as already up to date.
  const next = git(
    ['commit-tree', tree, ...(head ? ['-p', head] : [])],
    JSON.stringify({ version: 1, writeId: randomUUID(), claims }),
  )
  try {
    git(['push', '--no-follow-tags', 'work-queue', `${next}:${ref}`])
    return true
  } catch (error) {
    if (error instanceof Offline && tip() !== head) return false
    throw error
  }
}

function update(
  command: string,
  request: Request,
  current: Claim,
  head: string,
  others: Claim[],
) {
  const { owner, coordinator, account, model, base, branch, checkpoint } =
    request
  if (
    current.owner !== owner ||
    current.coordinator !== coordinator ||
    current.account !== account ||
    current.model !== model ||
    current.base !== base ||
    current.branch !== branch
  )
    return { status: 'owned' }
  if (request.issue.assignees.length === 0) {
    if (
      current.claimedUnassigned !== true ||
      current.state !== 'active' ||
      current.checkpoint
    )
      return { status: 'owned' }
    if (command === 'inspect') return { status: current.state, ...current }
    if (command !== 'cancel') return { status: 'owned' }
    const last = latest(request)
    if (
      current.revision !== request.revision ||
      last?.transition !== 'ready' ||
      last.at !== current.at
    )
      return { status: 'stale' }
    if (request.machines.some((m) => m.lanes.includes(current.ticket)))
      return { status: 'owned' }
    return { status: publish(head, others) ? 'cancelled' : 'conflict' }
  }
  if (command === 'cancel' || request.issue.assignees.length !== 1)
    return { status: 'owned' }
  if (command === 'inspect') return { status: current.state, ...current }
  if (current.revision !== request.revision || current.state === 'finished')
    return { status: 'stale' }
  const last = latest(request)
  if (!last || (last.at <= current.at && command !== 'resume'))
    return { status: 'stale' }
  if (command === 'finish') {
    if (last.transition !== 'finish') return { status: 'not-ready' }
    const done: Claim = {
      ...current,
      revision: randomUUID(),
      state: 'finished',
      at: last.at,
    }
    return publish(head, [...others, done])
      ? { status: 'finished' }
      : { status: 'conflict' }
  }
  if (
    checkpoint === undefined
      ? !beforeLane(request, current, command)
      : typeof checkpoint !== 'string' || !/^[a-f0-9]{40}$/.test(checkpoint)
  )
    return { status: 'stale' }
  if (command === 'pause') {
    if (current.state !== 'active' || last.transition !== 'wait')
      return { status: 'not-ready' }
    const saved: Claim = {
      ...current,
      revision: randomUUID(),
      checkpoint,
      attemptAt: checkpoint === undefined ? current.at : undefined,
      state: 'paused',
      at: last.at,
    }
    return publish(head, [...others, saved])
      ? { status: 'paused', ...saved }
      : { status: 'conflict' }
  }
  if (current.state !== 'paused' || current.checkpoint !== checkpoint)
    return { status: 'stale' }
  return undefined
}

function run(command: string, request: Request) {
  const invalid = validate(request, command)
  if (invalid) return invalid
  if (command === 'plan') return plan(request, [])
  if (
    !['claim', 'inspect', 'cancel', 'pause', 'resume', 'finish'].includes(
      command,
    )
  )
    return { status: 'invalid' }
  const url = git(['remote', 'get-url', '--all', 'work-queue'])
  if (
    !url ||
    url.includes('\n') ||
    url !== git(['remote', 'get-url', '--push', '--all', 'work-queue'])
  )
    return { status: 'invalid-remote' }
  const head = tip()
  const claims = readClaims(head)
  const { owner, coordinator, account, model, base, branch } = request
  const ticket = request.issue.number
  const current = claims.find((c) => c.ticket === ticket)
  const others = claims.filter((c) => c.ticket !== ticket)

  if (command !== 'claim') {
    if (!current) return { status: 'missing' }
    const result = update(command, request, current, head, others)
    if (result) return result
  } else if (current) return { status: 'conflict' }
  const decision = plan(request, others, command === 'resume')
  if (!decision.machine) return decision
  if (current && decision.at <= current.at) return { status: 'stale' }
  const claim: Claim = {
    owner,
    coordinator,
    account,
    model,
    base,
    branch,
    ticket,
    machine: decision.machine,
    claimedUnassigned: request.issue.assignees.length === 0,
    revision: randomUUID(),
    state: 'active',
    at: decision.at,
    checkpoint: current?.checkpoint,
  }
  return publish(head, [...others, claim])
    ? { status: current ? 'resumed' : 'claimed', ...claim }
    : { status: 'conflict' }
}

try {
  const request = JSON.parse(readFileSync(0, 'utf8'))
  console.log(JSON.stringify({ version: 1, ...run(process.argv[2], request) }))
} catch (error) {
  const status =
    error instanceof Offline
      ? 'unavailable'
      : error instanceof SyntaxError
        ? 'invalid-json'
        : 'invalid'
  console.log(
    JSON.stringify({
      version: 1,
      status,
      code: error instanceof Offline ? error.code : undefined,
    }),
  )
}
