import { createFileRoute } from '@tanstack/react-router'

async function handle({
  request,
  params,
}: {
  request: Request
  params: { token: string }
}) {
  const { serveVideo } = await import('#/platform/video-proxy')
  return serveVideo(request, params.token)
}

/** A video this server reads for a page whose browser may not (#3619). */
export const Route = createFileRoute('/api/video/$token')({
  server: { handlers: { GET: handle, HEAD: handle } },
})
