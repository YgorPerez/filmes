import { createFileRoute } from '@tanstack/react-router'

async function handle({
  request,
  params,
}: {
  request: Request
  params: { action: string }
}) {
  if (params.action === 'convite') {
    const { serveInvitation } = await import('#/platform/invitation')
    return serveInvitation(request)
  }
  const { serveTv } = await import('#/platform/households')
  return serveTv(request, params.action)
}

export const Route = createFileRoute('/api/tv/$action')({
  server: { handlers: { GET: handle, POST: handle } },
})
