import { createFileRoute } from '@tanstack/react-router'

/** A subtitle the server found for a file (#1942), as WebVTT. Shared by
 * every Casa and never changing, so any cache may keep it. */
async function serve({ params }: { params: { file: string } }) {
  const id = /^([0-9a-f]{32})\.vtt$/.exec(params.file)?.[1]
  const [{ servedSubtitle }, { translatedFile }] = await Promise.all([
    import('../../../../server/subtitles/sync'),
    import('../../../../server/subtitles/translate'),
  ])
  // A translation (#1944) is made on its first download; a subtitle found
  // by the title, aligned on its first (#1943).
  const vtt = id
    ? ((await translatedFile(id)) ?? (await servedSubtitle(id)))
    : null
  if (vtt === null) return new Response('Not found', { status: 404 })
  return new Response(vtt, {
    headers: {
      'content-type': 'text/vtt; charset=utf-8',
      'cache-control': 'public, max-age=31536000, immutable',
      'access-control-allow-origin': '*',
    },
  })
}

export const Route = createFileRoute('/api/legendas/$file')({
  server: { handlers: { GET: serve } },
})
