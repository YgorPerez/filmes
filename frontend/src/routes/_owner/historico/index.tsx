import { createFileRoute, redirect } from '@tanstack/react-router'
import { HISTORY_PATH } from '#/content/person-action'

// The Histórico's address (#1743) until it became the Diário's again (#2983): an old link opens the page.
export const Route = createFileRoute('/_owner/historico/')({
  beforeLoad: () => {
    throw redirect({ href: HISTORY_PATH, statusCode: 301 })
  },
})
