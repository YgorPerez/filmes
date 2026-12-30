import { createFileRoute } from '@tanstack/react-router'

/** Sincronizar de novo (#2048): `?desde=` the second the player is at. */
function fromOf(request: Request) {
  const value = new URL(request.url).searchParams.get('desde')
  if (value === null) return undefined
  const seconds = Number(value)
  return Number.isInteger(seconds) && seconds >= 0 && seconds <= 4 * 3600
    ? seconds * 1000
    : null
}

/** The answer under `id`: a translation (#1944) is made on its first
 * download; a subtitle found by the title, aligned on its first, to the
 * file's speech (#1945) or to another (#1943); aligned again around `from`
 * when asked. */
async function served(id: string, from?: number) {
  const [{ servedSubtitle }, { translatedFile }, { audioSyncedFile }] =
    await Promise.all([
      import('../../../../server/subtitles/sync'),
      import('../../../../server/subtitles/translate'),
      import('../../../../server/subtitles/local'),
    ])
  const vtt = await translatedFile(id)
  if (vtt !== null) return { vtt, final: true }
  return (await audioSyncedFile(id, from)) ?? (await servedSubtitle(id, from))
}

/** A subtitle the server found for a file (#1942), as WebVTT. Never
 * changing, so any cache may keep it; an OpenSubtitles.com file and its
 * translation have an id per Casa (map #2650), so a cache keeps one Casa's
 * copy under that Casa's address only. One that is not final (another source
 * stood in, #2653, or its reference could not be read) is not kept. */
async function serve({
  params,
  request,
}: {
  params: { file: string }
  request: Request
}) {
  if (params.file.startsWith('i-')) {
    const { inlineFile } = await import('../../../../server/subtitles/inline')
    const id = params.file.replace(/\.vtt$/, '')
    const file = inlineFile(id)
    const headers = {
      'cache-control': 'private, no-store',
      'content-type': 'text/vtt; charset=utf-8',
      'cross-origin-resource-policy': 'same-origin',
    }
    if (file) {
      const { mayReadInline } = await import('#/platform/households')
      const allowed = file.reader
        ? await file.reader.allows(request)
        : await mayReadInline(request, file.household)
      if (allowed) {
        const current = inlineFile(id)
        if (current) return new Response(current.vtt, { headers })
      }
    }
    return new Response(null, { status: 404, headers })
  }
  const id = /^([0-9a-f]{32})\.vtt$/.exec(params.file)?.[1]
  const from = fromOf(request)
  if (from === null) return new Response('Bad request', { status: 400 })
  const answer = id ? await served(id, from) : null
  if (!answer) return new Response('Not found', { status: 404 })
  return new Response(answer.vtt, {
    headers: {
      'content-type': 'text/vtt; charset=utf-8',
      'cache-control': answer.final
        ? 'public, max-age=31536000, immutable'
        : 'no-store',
      'access-control-allow-origin': '*',
    },
  })
}

export const Route = createFileRoute('/api/legendas/$file')({
  server: { handlers: { GET: serve } },
})
