import { createFileRoute, redirect } from '@tanstack/react-router'
import { ratingModeHref, ratingModeSearch } from '#/content/gallery-search'

export const Route = createFileRoute('/_owner/galeria/avaliar')({
  validateSearch: ratingModeSearch,
  beforeLoad: ({ search }) => {
    throw redirect({ href: ratingModeHref(search), replace: true })
  },
})
