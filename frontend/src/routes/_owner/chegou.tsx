import { createFileRoute, redirect } from '@tanstack/react-router'

// Chegou is a Destaque of Explorar (#2715, spec #2709): an old `/chegou`
// link opens Explorar with it.
export const Route = createFileRoute('/_owner/chegou')({
  beforeLoad: () => {
    throw redirect({
      to: '/explorar',
      search: { destaque: 'chegou' },
      statusCode: 301,
    })
  },
})
