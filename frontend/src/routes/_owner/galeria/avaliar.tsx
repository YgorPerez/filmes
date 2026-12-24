import { createFileRoute, redirect } from '@tanstack/react-router'
import { rateFromHref, ratingModeSearch } from '#/content/gallery-search'

export const Route = createFileRoute('/_owner/galeria/avaliar')({
  validateSearch: ratingModeSearch,
  beforeLoad: ({ search }) => {
    throw redirect({ href: rateFromHref(search), replace: true })
  },
})
