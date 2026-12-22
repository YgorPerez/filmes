import { createFileRoute } from '@tanstack/react-router'

async function handle({ request }: { request: Request }) {
  const { serveFailureReports } = await import('#/platform/failure-reports')
  return serveFailureReports(request)
}

// Where the site and the app send their Relatórios de falha (#2923).
export const Route = createFileRoute('/api/falhas')({
  server: { handlers: { GET: handle, POST: handle } },
})
