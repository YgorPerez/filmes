import { createFileRoute, redirect } from '@tanstack/react-router'
import { releasesSearch } from '#/content/paths'

// The Lançamentos are a Destaque of Explorar (#2715, spec #2709): an old
// `/lancamentos` link opens Explorar with them and keeps its filters.
export const Route = createFileRoute('/lancamentos')({
  validateSearch: releasesSearch,
  beforeLoad: ({ search }) => {
    throw redirect({
      to: '/explorar',
      search: { destaque: 'lancamentos', ...search },
      statusCode: 301,
    })
  },
})
