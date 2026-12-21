import {
  viewQueue,
  confirmQueueItem,
  searchCatalog,
  exportSource,
  type Engine,
  type Author,
} from '@filmes/engine'
import {
  csvColumnsOf,
  csvTextOf,
  csvMappingOf,
  MAX_UPLOAD_BYTES,
} from '#/content/gallery-search'
import { reply } from './app-reply'
import { finderFile } from './imports'

/** Keep JSON for queue actions and clients that sent the export in base64. */
export async function importBody(request: Request): Promise<unknown> {
  if (!request.headers.get('content-type')?.startsWith('multipart/form-data'))
    return request.json().catch(() => null)
  const data = await request.formData().catch(() => null)
  const file = data?.get('file')
  const metadata = data?.get('metadata')
  if (!(file instanceof File) || typeof metadata !== 'string') return null
  try {
    const fields: unknown = JSON.parse(metadata)
    if (!fields || typeof fields !== 'object') return null
    return {
      ...fields,
      content:
        file.size <= MAX_UPLOAD_BYTES
          ? Buffer.from(await file.arrayBuffer())
          : null,
    }
  } catch {
    return null
  }
}

function exportBytes(value: unknown) {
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
export async function finderImport(
  engine: Engine,
  owner: Author & { person: string },
  body: unknown,
) {
  if (
    !body ||
    typeof body !== 'object' ||
    !('person' in body) ||
    body.person !== owner.person
  )
    return reply({ error: 'forbidden' }, 403)
  if (!('action' in body)) return invalid()
  const author = { name: owner.name, email: owner.email }
  const pending = async () => {
    const result = await engine.run(viewQueue)
    if (result.exitCode !== 0) return null
    return result.output.items
      .filter((item) => item.people.includes(owner.person))
      .map(({ id, name, year }) => ({ id, name, year }))
  }
  if (
    body.action === 'queue' ||
    body.action === 'resolve' ||
    body.action === 'search'
  ) {
    const queue = await pending()
    if (!queue) return reply({ error: 'unavailable' }, 503)
    if (body.action === 'queue') return reply({ queue })
    if (
      !('id' in body) ||
      typeof body.id !== 'string' ||
      !queue.some((item) => item.id === body.id)
    )
      return invalid()
    if (body.action === 'search') {
      if (
        !('query' in body) ||
        typeof body.query !== 'string' ||
        body.query.length > 200
      )
        return invalid()
      const found = await engine.run(
        searchCatalog({ query: body.query, kinds: ['film'] }),
      )
      return found.exitCode === 0
        ? reply({
            films: found.output.films.map(({ id, title, year }) => ({
              id,
              title,
              year,
            })),
          })
        : invalid()
    }
    if (
      !('film' in body) ||
      typeof body.film !== 'string' ||
      !/^tt[0-9]+$/.test(body.film)
    )
      return invalid()
    const done = await engine.run(
      confirmQueueItem({
        id: body.id,
        film: body.film,
        author,
        onlyPerson: owner.person,
      }),
    )
    if (done.exitCode !== 0)
      return done.output.error.code === 'item_not_queued'
        ? reply({ error: 'forbidden' }, 403)
        : invalid()
    return reply({ queue: queue.filter((item) => item.id !== body.id) })
  }
  if (
    (body.action !== 'preview' && body.action !== 'apply') ||
    !('original' in body) ||
    typeof body.original !== 'string' ||
    !('content' in body)
  )
    return invalid()
  const content = exportBytes(body.content)
  if (!content?.length || content.length > MAX_UPLOAD_BYTES) return invalid()
  const original = body.original
  if (!original.trim() || original.length > 255 || /[\\/\r\n\0]/.test(original))
    return invalid()
  const source = exportSource(content) ?? 'csv'
  const file = { original, content }
  const fields = new URLSearchParams()
  if (source === 'csv') {
    const text = csvTextOf(content)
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
    if (!body.mapping || typeof body.mapping !== 'object') return invalid()
    for (const [key, value] of Object.entries(body.mapping)) {
      if (typeof value !== 'string') return invalid()
      fields.set(key, value)
    }
  }
  const mapping = csvMappingOf(fields)
  const action =
    source === 'csv'
      ? mapping && { ...file, kind: 'csv' as const, mapping }
      : { ...file, kind: source }
  if (!action) return invalid()
  const done = await finderFile(
    engine,
    owner.person,
    action,
    author,
    body.action === 'preview',
  )
  return done.exitCode === 0 ? reply({ source, ...done.output }) : invalid()
}
