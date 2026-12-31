import { createFileRoute } from '@tanstack/react-router'

const HEADERS = {
  'cache-control': 'private, no-store',
  'content-type': 'text/vtt; charset=utf-8',
  'cross-origin-resource-policy': 'same-origin',
}

/** A subtitle that came inside a Casa's own source (#5884), as WebVTT. It is
 * read by whom the listing was made for: a device by its pairing, a Chromecast
 * by its grant, and otherwise a profile or a shared browser in that Casa. No
 * cache keeps it, and a refusal is the answer of one that does not exist. */
async function serve({
  params,
  request,
}: {
  params: { id: string }
  request: Request
}) {
  const [{ inlineFile }, { mayReadInline }] = await Promise.all([
    import('../../../../server/subtitles/inline'),
    import('#/platform/households'),
  ])
  const id = `i-${params.id}`
  const file = inlineFile(id)
  const allowed =
    file &&
    (file.reader
      ? await file.reader.allows(request)
      : await mayReadInline(request, file.household))
  // Read again: its Casa may have been closed while the reader was checked.
  const current = allowed ? inlineFile(id) : undefined
  return current
    ? new Response(current.vtt, { headers: HEADERS })
    : new Response(null, { status: 404, headers: HEADERS })
}

export const Route = createFileRoute('/api/legendas/i-{$id}.vtt')({
  server: { handlers: { GET: serve } },
})
