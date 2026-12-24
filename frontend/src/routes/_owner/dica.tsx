import { createFileRoute, redirect } from '@tanstack/react-router'

// The Dica (#1179) has no page of its own any more (#1481, map #1209):
// O que assistir? and its same-phone swipe took its place. An old link opens
// Nova Sessão, a Dica of Séries de TV with "Série" already chosen. The
// engine's `tip` and the MCP's stay.
export const Route = createFileRoute('/_owner/dica')({
  beforeLoad: ({ search }) => {
    const shows = (search as Record<string, unknown>).tipo === 'serie'
    throw redirect({
      href: shows ? '/sessoes/nova?tipo=serie' : '/sessoes/nova',
      statusCode: 301,
    })
  },
})
