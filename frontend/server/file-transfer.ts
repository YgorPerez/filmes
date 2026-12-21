import { randomUUID } from 'node:crypto'
import type { Engine, Author } from '@filmes/engine'
import { finderImport } from '#/platform/finder-import'
import { MAX_UPLOAD_BYTES } from '#/content/gallery-search'
import { accountZip } from './account-zip'
import { personCsv } from './person-csv'

type Grant = {
  authorized: Engine
  owner: Author & { person: string }
  account: string
  active: () => boolean
}
type Session = {
  household: string
  approved?: Grant
  files?: Endpoint
}
export type Endpoint = {
  id: string
  name: string
  listening?: boolean
  job?: Job
}
type Body = Record<string, unknown>
type Job = {
  operation: string
  kind: string
  tv: Endpoint
  phone: Endpoint
  stage: string
  original?: string
  mapping?: unknown
  report?: unknown
  token?: string
  columns?: unknown
  active: () => boolean
}
const formats = ['imdb', 'letterboxd', 'letterboxd-watchlist', 'zip']
const uploads = new Map<Job, Buffer>()
const refused = () =>
  Response.json(
    {},
    { status: 403, headers: { 'cache-control': 'private, no-store' } },
  )

function finish(job: Job, stage: string) {
  uploads.delete(job)
  job.stage = stage
  delete job.token
  delete job.columns
  if (stage !== 'done') delete job.report
}
function terminal(job: Job) {
  return ['done', 'cancelled', 'failed'].includes(job.stage)
}
function current(endpoint: Endpoint) {
  const job = endpoint.job
  if (job && !terminal(job) && !job.active()) finish(job, 'failed')
  return job
}

function available(
  sessions: Iterable<Session>,
  session: Session,
  grant: Grant,
) {
  const phones = []
  for (const other of sessions) {
    const phone = other.files
    if (
      other !== session &&
      other.household === session.household &&
      phone?.listening &&
      other.approved?.account === grant.account &&
      other.approved.active()
    ) {
      phones.push({ phone, grant: other.approved })
    }
  }
  return phones
}

function summary(endpoint: Endpoint, job: Job) {
  const { operation, stage, kind, tv, phone, report, columns, original } = job
  return {
    operation,
    stage,
    kind,
    destination: phone.name,
    local: phone === tv,
    source: tv.name,
    ...(endpoint === tv && { report, columns, original }),
  }
}

function begin(
  endpoint: Endpoint,
  phones: ReturnType<typeof available>,
  grant: Grant,
  body: Body,
) {
  const { kind, destination } = body
  if (
    typeof kind !== 'string' ||
    ![...formats, 'import', 'restore'].includes(kind)
  )
    return false
  const other = phones.find(({ phone }) => phone.id === destination)
  const phone = destination === 'local' ? endpoint : other?.phone
  if (!phone) return false
  phone.listening = false
  endpoint.listening = false
  const job: Job = {
    operation: randomUUID(),
    kind,
    tv: endpoint,
    phone,
    stage: formats.includes(kind) ? 'confirm' : 'select',
    active: () => grant.active() && (!other || other.grant.active()),
  }
  endpoint.job = job
  phone.job = job
  return true
}

async function readFile(job: Job, grant: Grant, apply: boolean) {
  const { authorized, account, owner } = grant
  const person = owner.person
  job.stage = apply ? 'applying' : 'reading'
  const content = uploads.get(job)
  const restore = job.kind === 'restore'
  if (!restore && !content) return finish(job, 'failed')
  const response = restore
    ? await accountZip(authorized, account, owner, {
        person,
        action: apply ? 'restore' : 'preview',
        content,
        token: job.token,
      })
    : await finderImport(authorized, owner, {
        person,
        action: apply ? 'apply' : 'preview',
        content,
        original: job.original,
        ...(job.mapping ? { mapping: job.mapping } : {}),
      })
  if (!response.ok || !job.active()) return finish(job, 'failed')
  const result = (await response.json()) as Body
  if (result.columns) {
    job.columns = result.columns
    job.stage = 'map'
    return
  }
  job.report = restore ? result.report : result
  if (apply) return finish(job, 'done')
  if (restore) {
    uploads.delete(job)
    job.token = String(result.token)
  }
  job.stage = 'preview'
}

async function download(job: Job, grant: Grant) {
  job.stage = 'saving'
  const { authorized, account, owner } = grant
  const person = owner.person
  const result =
    job.kind === 'zip'
      ? await accountZip(authorized, account, owner, {
          person,
          action: 'backup',
        })
      : await personCsv(authorized, account, person, {
          person,
          format: job.kind,
        })
  if (!result.ok || !job.active()) {
    finish(job, 'failed')
    return
  }
  return (await result.json()) as Body
}

async function advance(job: Job, endpoint: Endpoint, grant: Grant, body: Body) {
  const { step } = body
  const { stage, tv, phone } = job
  if (
    step === 'cancel' &&
    ['select', 'map', 'preview', 'confirm', 'save'].includes(stage)
  ) {
    finish(job, 'cancelled')
  } else if (endpoint === phone && step === 'upload' && stage === 'select') {
    if (
      !Buffer.isBuffer(body.content) ||
      body.content.length > MAX_UPLOAD_BYTES ||
      typeof body.original !== 'string'
    )
      return false
    while (uploads.size >= 10) {
      const oldest = uploads.keys().next().value
      if (!oldest || (oldest.stage !== 'map' && oldest.stage !== 'preview'))
        return false
      finish(oldest, 'failed')
    }
    uploads.set(job, body.content)
    // An abandoned selection must not retain a private upload indefinitely.
    setTimeout(() => uploads.delete(job), 300_000).unref()
    job.original = body.original
    await readFile(job, grant, false)
  } else if (endpoint === tv && step === 'map' && stage === 'map') {
    job.mapping = body.mapping
    await readFile(job, grant, false)
  } else if (endpoint === tv && step === 'confirm' && stage === 'preview') {
    await readFile(job, grant, true)
  } else if (endpoint === tv && step === 'confirm' && stage === 'confirm') {
    job.stage = 'save'
  } else if (endpoint === phone && step === 'download' && stage === 'save') {
    return (await download(job, grant)) ?? {}
  } else if (endpoint === phone && step === 'finish' && stage === 'saving') {
    finish(job, body.saved === true ? 'done' : 'failed')
  } else return false
  return {}
}

export async function fileTransfer(
  sessions: Iterable<Session>,
  session: Session,
  grant: Grant,
  name: string,
  body: Body,
  proof: string,
) {
  const endpoint: Endpoint = (session.files ??= { name, id: randomUUID() })
  const phones = available(sessions, session, grant)
  const job = current(endpoint)
  const { step } = body
  let file: Body | false = {}
  if (step === 'listen' || step === 'begin' || step === 'reset') {
    if (job && !terminal(job)) return refused()
    if (step === 'begin') {
      if (!begin(endpoint, phones, grant, body)) return refused()
    } else {
      delete endpoint.job
      endpoint.listening = step === 'listen'
    }
  } else if (step !== 'status') {
    if (!job || body.operation !== job.operation) return refused()
    try {
      file = await advance(job, endpoint, grant, body)
    } catch {
      finish(job, 'failed')
    }
    if (!file) return refused()
  }
  if (!grant.active()) return refused()
  return Response.json(
    {
      proof,
      ...file,
      ...(endpoint.job
        ? summary(endpoint, endpoint.job)
        : {
            stage: endpoint.listening ? 'listening' : 'idle',
            phones: phones.map(({ phone: { name, id } }) => ({ name, id })),
          }),
    },
    { headers: { 'cache-control': 'private, no-store' } },
  )
}
