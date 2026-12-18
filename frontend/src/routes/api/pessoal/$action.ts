import { createFileRoute } from '@tanstack/react-router'

/** The Entrada pessoal of the Android phone (#2102): her Perfil and Histórico
 * for a `finder` bearer token. */
async function handle({
  request,
  params,
}: {
  request: Request
  params: { action: string }
}) {
  const { handlePersonalRequest } = await import('#/platform/mcp-endpoint')
  return handlePersonalRequest(request, params.action)
}

export const Route = createFileRoute('/api/pessoal/$action')({
  server: { handlers: { GET: handle } },
})
