import { cleanAnimeXml } from '@filmes/engine/anime-xml'
import {
  transferKinds,
  type TransferKind,
  type TransferStage,
} from '@filmes/finder/transfer'
import { randomUUID } from 'node:crypto'
import type { Engine, Author } from '@filmes/engine'
import { finderImport } from '#/platform/finder-import'
import {
  animeNumbers,
  genericUpload,
  isGzip,
  zipHeader,
  MAX_UPLOAD_BYTES,
} from '#/content/import-form'
import { accountZip, personCsv } from './account-zip'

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
  fresh?: () => boolean
}
export type Endpoint = {
  id: string
  name: string
  listening?: boolean
  fresh: () => boolean
  job?: Job
}
type Body = Record<string, unknown>
type Job = {
  operation: string
  kind: TransferKind
  tv: Endpoint
  phone: Endpoint
  stage: TransferStage
  original?: string
  refusal?: string
  scale?: string
  mapping?: unknown
  report?: unknown
  token?: string
  columns?: unknown
  active: () => boolean
}
const uploads = new Map<Job, Buffer>()
const refused = () =>
  Response.json(
    {},
    { status: 403, headers: { 'cache-control': 'private, no-store' } },
  )

function finish(job: Job, stage: TransferStage) {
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

function listening(phone?: Endpoint): phone is Endpoint {
  return !!phone?.listening && phone.fresh()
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
      listening(phone) &&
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
    ...(endpoint === tv && { report, columns, original, refusal: job.refusal }),
  }
}

type TransferRequest = {
  endpoint: Endpoint
  phones: ReturnType<typeof available>
  grant: Grant
  body: Body
}
function begin({ endpoint, phones, grant, body }: TransferRequest) {
  const { destination } = body
  const kind = transferKinds.find((value) => value === body.kind)
  if (!kind) return false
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
    stage: kind !== 'import' && kind !== 'restore' ? 'confirm' : 'select',
    active: () =>
      endpoint.fresh() &&
      phone.fresh() &&
      grant.active() &&
      (!other || other.grant.active()),
  }
  endpoint.job = job
  phone.job = job
  return {}
}

async function inspectFile(job: Job, grant: Grant, apply: boolean) {
  const { authorized, account, owner } = grant
  const person = owner.person

  const content = uploads.get(job)
  const restore = job.kind === 'restore'
  if (!restore && !content) return null
  return restore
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
        scale: job.scale,
        ...(job.mapping ? { mapping: job.mapping } : {}),
      })
}

async function readFile(job: Job, grant: Grant, apply: boolean) {
  job.stage = apply ? 'applying' : 'reading'
  const restore = job.kind === 'restore'
  const response = await inspectFile(job, grant, apply)
  if (!response || !job.active()) return finish(job, 'failed')
  if (!response.ok) {
    if (!restore && response.status === 400) {
      const { error } = (await response.json()) as Body
      if (typeof error === 'string' && error.startsWith('anime_'))
        job.refusal = error
    }
    return finish(job, 'failed')
  }
  const result = (await response.json()) as Body
  if (result.needsScale) {
    job.stage = 'scale'
    return
  }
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

async function uploadFile(job: Job, grant: Grant, body: Body) {
  if (
    !Buffer.isBuffer(body.content) ||
    body.content.length > MAX_UPLOAD_BYTES ||
    typeof body.original !== 'string'
  )
    return false
  if (isGzip(body.content)) {
    job.refusal = 'anime_gzip'
    finish(job, 'failed')
    return {}
  }
  while (uploads.size >= 10) {
    const oldest = uploads.keys().next().value
    if (!oldest || !['map', 'scale', 'preview'].includes(oldest.stage))
      return false
    finish(oldest, 'failed')
  }
  const zip = zipHeader(body.content)
  const text = zip ? '' : body.content.toString('utf8').trimStart()
  const xml = text.startsWith('<')
  const clean = xml
    ? cleanAnimeXml(body.content)
    : text.startsWith('{')
      ? animeNumbers(text)
      : null
  if (typeof clean === 'object' && clean !== null) {
    console.warn('File transfer refused:', clean.reason)
    job.refusal = clean.reason
    finish(job, 'failed')
    return {}
  }
  if (
    clean === false ||
    (job.kind !== 'import' && !zip) ||
    (clean === null && !genericUpload(body.content))
  ) {
    job.refusal = 'anime_json'
    finish(job, 'failed')
    return {}
  }
  uploads.set(job, clean === null ? body.content : Buffer.from(clean))
  // An abandoned selection must not retain a private upload indefinitely.
  setTimeout(() => uploads.delete(job), 300_000).unref()
  job.original = xml
    ? 'lista.xml'
    : clean !== null
      ? 'lista.json'
      : body.original
  await readFile(job, grant, false)

  return {}
}

async function onPhone(job: Job, grant: Grant, body: Body) {
  switch (job.stage) {
    case 'select':
      return body.step === 'upload' ? uploadFile(job, grant, body) : false
    case 'save':
      if (body.step !== 'download') return false
      return (await download(job, grant)) ?? {}
    case 'saving':
      if (body.step !== 'finish') return false
      finish(job, body.saved === true ? 'done' : 'failed')
      return {}
    default:
      return false
  }
}
async function onTv(job: Job, grant: Grant, body: Body) {
  if (
    job.stage === 'scale' &&
    body.step === 'scale' &&
    typeof body.scale === 'string' &&
    ['3', '5', '10', '100'].includes(body.scale)
  ) {
    job.scale = body.scale
    await readFile(job, grant, false)
  } else if (job.stage === 'map' && body.step === 'map') {
    job.mapping = body.mapping
    await readFile(job, grant, false)
  } else if (body.step === 'confirm' && job.stage === 'preview') {
    await readFile(job, grant, true)
  } else if (body.step === 'confirm' && job.stage === 'confirm') {
    job.stage = 'save'
  } else return false
  return {}
}
async function advance(job: Job, endpoint: Endpoint, grant: Grant, body: Body) {
  if (
    body.step === 'cancel' &&
    ['select', 'scale', 'map', 'preview', 'confirm', 'save'].includes(job.stage)
  ) {
    finish(job, 'cancelled')
    return {}
  }
  if (['select', 'save', 'saving'].includes(job.stage))
    return endpoint === job.phone && onPhone(job, grant, body)
  return endpoint === job.tv && onTv(job, grant, body)
}

async function command(request: TransferRequest) {
  const { endpoint, grant, body } = request
  const job = current(endpoint)
  const { step } = body
  if (step === 'status') return {}
  if (['listen', 'begin', 'reset'].includes(String(step))) {
    if (job && !terminal(job)) return false
    if (step === 'begin') return begin(request)
    delete endpoint.job
    endpoint.listening = step === 'listen'
    return {}
  }
  if (!job || body.operation !== job.operation) return false
  try {
    return await advance(job, endpoint, grant, body)
  } catch {
    finish(job, 'failed')
    return {}
  }
}
export async function fileTransfer(
  sessions: Iterable<Session>,
  session: Session,
  grant: Grant,
  name: string,
  body: Body,
  proof: string,
) {
  if (!session.fresh) return refused()
  const endpoint: Endpoint = (session.files ??= {
    name,
    id: randomUUID(),
    fresh: session.fresh,
  })
  const phones = available(sessions, session, grant)
  const file = await command({ endpoint, phones, grant, body })
  if (!file) return refused()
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
