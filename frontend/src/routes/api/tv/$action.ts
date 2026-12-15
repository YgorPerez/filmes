import { createFileRoute } from '@tanstack/react-router'

async function handle({
  request,
  params,
}: {
  request: Request
  params: { action: string }
}) {
  const { serveTv } = await import('#/platform/households')
  return serveTv(request, params.action)
}

export const Route = createFileRoute('/api/tv/$action')({
  server: { handlers: { GET: handle, POST: handle } },
})
