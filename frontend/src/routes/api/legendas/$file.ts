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

/** A subtitle the server found for a file (#1942), as WebVTT. Never
 * changing, so any cache may keep it; an OpenSubtitles.com file and its
 * translation have an id per Casa (map #2650), so a cache keeps one Casa's
 * copy under that Casa's address only. One another source stood in for
 * (#2653) is not kept: the address's own file may come later. */
async function serve({
  params,
  request,
}: {
  params: { file: string }
  request: Request
}) {
  const id = /^([0-9a-f]{32})\.vtt$/.exec(params.file)?.[1]
  const from = fromOf(request)
  if (from === null) return new Response('Bad request', { status: 400 })
  const [
    { servedSubtitle },
    { translatedFile },
    { audioSyncedFile },
    { standsIn },
  ] = await Promise.all([
    import('../../../../server/subtitles/sync'),
    import('../../../../server/subtitles/translate'),
    import('../../../../server/subtitles/local'),
    import('../../../../server/subtitles'),
  ])
  // A translation (#1944) is made on its first download; a subtitle found
  // by the title, aligned on its first, to another (#1943) or to the
  // file's speech (#1945); aligned again around `desde` when asked.
  const vtt = id
    ? ((await translatedFile(id)) ??
      (await audioSyncedFile(id, from)) ??
      (await servedSubtitle(id, from)))
    : null
  if (!id || vtt === null) return new Response('Not found', { status: 404 })
  return new Response(vtt, {
    headers: {
      'content-type': 'text/vtt; charset=utf-8',
      'cache-control': standsIn(id)
        ? 'no-store'
        : 'public, max-age=31536000, immutable',
      'access-control-allow-origin': '*',
    },
  })
}

export const Route = createFileRoute('/api/legendas/$file')({
  server: { handlers: { GET: serve } },
})
