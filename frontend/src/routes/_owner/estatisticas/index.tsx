import { createFileRoute, redirect } from '@tanstack/react-router'
import { statsPath } from '#/content/paths'

// `/estatisticas` typed in (#927): the Estatísticas of the Dono logged in,
// at her page. The gate of `_owner` sends whoever is not to the login.
export const Route = createFileRoute('/_owner/estatisticas/')({
  beforeLoad: ({ context: { owner } }) => {
    throw redirect({ href: statsPath(owner.person) })
  },
})
