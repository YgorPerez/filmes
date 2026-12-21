import { MAX_UPLOAD_BYTES } from '#/content/gallery-search'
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
