import { createFileRoute, redirect } from '@tanstack/react-router'
import { gallerySearch } from '#/content/gallery-search'

// The Catálogo search is Explorar's box (#1478): an old `/buscar?q=` link
// opens Explorar with its text.
export const Route = createFileRoute('/_owner/buscar')({
  validateSearch: (search) => {
    const { q } = gallerySearch({ q: search.q })
    return q === undefined ? {} : { q }
  },
  beforeLoad: ({ search }) => {
    throw redirect({ to: '/explorar', search, statusCode: 301 })
  },
})
