import { createFileRoute, redirect } from '@tanstack/react-router'
import { gallerySearch } from '#/content/gallery-search'

// The Galeria moved to Explorar (#1478): an old link keeps its filters.
export const Route = createFileRoute('/_owner/galeria/')({
  validateSearch: gallerySearch,
  beforeLoad: ({ search }) => {
    throw redirect({ to: '/explorar', search, statusCode: 301 })
  },
})
