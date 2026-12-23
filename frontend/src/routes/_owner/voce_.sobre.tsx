import { createFileRoute } from '@tanstack/react-router'
import { AboutPage } from '#/ui/about-page'
import { pendingShape } from '#/ui/page-pending'

// Sobre o Finder (#2945), from Você: the version and its update, the news,
// the app download and the legal pages.
export const Route = createFileRoute('/_owner/voce_/sobre')({
  component: AboutPage,
  pendingComponent: pendingShape('list'),
})
