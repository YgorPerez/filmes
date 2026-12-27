import {
  viewQueue,
  confirmQueueItem,
  searchCatalog,
  exportSource,
  type Engine,
  type Author,
} from '@filmes/engine'
import {
  genericUpload,
  csvColumnsOf,
  csvUpload,
  csvMappingOf,
  MAX_UPLOAD_BYTES,
} from '#/content/import-form'
import { reply, unavailable } from './app-reply'
import { finderFile, animeList } from './imports'

function exportBytes(value: unknown) {
  const bytes = decodeExport(value)
  return bytes?.length && bytes.length <= MAX_UPLOAD_BYTES ? bytes : null
}

function decodeExport(value: unknown) {
  if (Buffer.isBuffer(value)) return value
  if (
    typeof value !== 'string' ||
    value.length > 4 * Math.ceil(MAX_UPLOAD_BYTES / 3)
  )
    return null
  const bytes = Buffer.from(value, 'base64')
  return bytes.toString('base64') === value ? bytes : null
}

const invalid = () => reply({ error: 'invalid_file' }, 400)
const forbidden = () => reply({ error: 'forbidden' }, 403)

type Owner = Author & { person: string }
type RequestBody = { action: unknown }

export async function finderImport(
  engine: Engine,
  owner: Owner,
  body: unknown,
) {
  if (
    !body ||
    typeof body !== 'object' ||
    !('person' in body) ||
    body.person !== owner.person
  )
    return forbidden()
  if (!('action' in body)) return invalid()
  switch (body.action) {
    case 'queue':
    case 'search':
    case 'resolve':
      return handleQueue(engine, owner, body)
    case 'preview':
    case 'apply':
      return handleFile(engine, owner, body)
    default:
      return invalid()
  }
}

async function handleQueue(engine: Engine, owner: Owner, body: RequestBody) {
  const result = await engine.run(viewQueue)
  if (result.exitCode !== 0) return unavailable()
  const queue = result.output.items
    .filter((item) => item.people.includes(owner.person))
    .map(({ id, name, year }) => ({ id, name, year }))
  if (body.action === 'queue') return reply({ queue })
  if (
    !('id' in body) ||
    typeof body.id !== 'string' ||
    !queue.some((item) => item.id === body.id)
  )
    return invalid()
  if (body.action === 'search') return searchFilms(engine, body)
  const refusal = await resolveItem(engine, owner, body.id, body)
  return (
    refusal ?? reply({ queue: queue.filter((item) => item.id !== body.id) })
  )
}

async function resolveItem(
  engine: Engine,
  owner: Owner,
  id: string,
  body: RequestBody,
) {
  if (
    !('film' in body) ||
    typeof body.film !== 'string' ||
    !/^tt[0-9]+$/.test(body.film)
  )
    return invalid()
  const done = await engine.run(
    confirmQueueItem({
      id,
      film: body.film,
      author: { name: owner.name, email: owner.email },
      onlyPerson: owner.person,
    }),
  )
  if (done.exitCode !== 0)
    return done.output.error.code === 'item_not_queued'
      ? forbidden()
      : invalid()
  return null
}

async function searchFilms(engine: Engine, body: RequestBody) {
  if (
    !('query' in body) ||
    typeof body.query !== 'string' ||
    body.query.length > 200
  )
    return invalid()
  const found = await engine.run(
    searchCatalog({ query: body.query, kinds: ['film'] }),
  )
  if (found.exitCode !== 0) return invalid()
  return reply({
    films: found.output.films.map(({ id, title, year }) => ({
      id,
      title,
      year,
    })),
  })
}

function csvMapping(body: RequestBody, original: string, content: Buffer) {
  const text = csvUpload(content)
  if (text === null) return invalid()
  const columns = csvColumnsOf(text)
  if (
    columns.length === 0 ||
    columns.length > 100 ||
    !original.toLowerCase().endsWith('.csv')
  )
    return invalid()
  if (!('mapping' in body))
    return body.action === 'preview' && /[\r\n]/.test(text.trim())
      ? reply({ columns })
      : invalid()
  return mappedColumns(body.mapping)
}

function mappedColumns(mapping: unknown) {
  if (!mapping || typeof mapping !== 'object') return invalid()
  const fields = new URLSearchParams()
  for (const [key, value] of Object.entries(mapping)) {
    if (typeof value !== 'string') return invalid()
    fields.set(key, value)
  }
  return csvMappingOf(fields) ?? invalid()
}

function uploadedFile(body: RequestBody) {
  if (
    !('original' in body) ||
    typeof body.original !== 'string' ||
    !('content' in body)
  )
    return null
  const content = exportBytes(body.content)
  if (!content) return null
  const original = body.original
  if (!original.trim() || original.length > 255 || /[\\/\r\n\0]/.test(original))
    return null
  return { original, content }
}

async function handleFile(engine: Engine, owner: Owner, body: RequestBody) {
  const file = uploadedFile(body)
  if (!file) return invalid()
  const head = file.content.subarray(0, 256)
  if (
    (head.toString('utf8').trimStart().startsWith('{') &&
      !exportSource(file.content)) ||
    (head[0] === 31 && head[1] === 139) ||
    head.toString('utf8').trimStart().startsWith('<') ||
    /\.xml(?:\.gz)?$/i.test(file.original)
  ) {
    const result = await animeList(
      engine,
      owner.person,
      { name: owner.name, email: owner.email },
      file.content,
      body.action === 'preview',
      'scale' in body ? body.scale : undefined,
    )
    if (
      'error' in result &&
      result.error === 'anime_scale' &&
      body.action === 'preview'
    )
      return reply({ needsScale: true })
    return 'error' in result
      ? reply({ error: result.error }, 400)
      : reply(result)
  }
  if (!genericUpload(file.content)) return invalid()
  const source = exportSource(file.content) ?? 'csv'
  let action
  if (source === 'csv') {
    const mapping = csvMapping(body, file.original, file.content)
    if (mapping instanceof Response) return mapping
    action = { ...file, kind: source, mapping } as const
  } else {
    action = { ...file, kind: source }
  }
  const done = await finderFile(
    engine,
    owner.person,
    action,
    { name: owner.name, email: owner.email },
    body.action === 'preview',
  )
  return done.exitCode === 0 ? reply({ source, ...done.output }) : invalid()
}
