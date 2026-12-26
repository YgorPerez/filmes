import { createFileRoute } from '@tanstack/react-router'
import { readMyModeration } from '#/content/profile-reads'
import { moderationSearch } from '#/content/moderation-search'
import { BlockedScreen, BlockedSkeleton, ModerationNotice } from '#/ui/profile'

// Bloqueados, under Amigos (#604; its own screen in #993, map #985): whom
// she blocks, each with Desbloquear. Bloquear and Desbloquear post to
// `/moderacao/acao`, which lands here with `?moderacao=`.
export const Route = createFileRoute('/_owner/amigos/bloqueados')({
  validateSearch: moderationSearch,
  loader: () => readMyModeration(),
  pendingComponent: BlockedSkeleton,
  component: BlockedRoute,
})

function BlockedRoute() {
  const { blocked } = Route.useLoaderData()
  const search = Route.useSearch()
  return (
    <BlockedScreen
      people={blocked}
      notice={
        <ModerationNotice
          notice={search.moderacao}
          refusal={search['moderacao-erro']}
        />
      }
    />
  )
}
