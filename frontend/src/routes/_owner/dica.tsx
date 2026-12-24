import { createFileRoute, redirect } from '@tanstack/react-router'

// The Dica (#1179) has no page of its own any more (#1481, map #1209):
// O que assistir? and its same-phone swipe took its place. An old link opens
// Nova Sessão, a Dica of Séries de TV with "Série" already chosen. The
// engine's `tip` and the MCP's stay. An anime's (#3189) opens with "Anime".
export const Route = createFileRoute('/_owner/dica')({
  beforeLoad: ({ search }) => {
    const { tipo } = search as Record<string, unknown>
    const kept = tipo === 'serie' || tipo === 'anime'
    throw redirect({
      href: kept ? `/sessoes/nova?tipo=${tipo}` : '/sessoes/nova',
      statusCode: 301,
    })
  },
})
