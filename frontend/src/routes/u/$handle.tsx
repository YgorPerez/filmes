import { createFileRoute, notFound } from '@tanstack/react-router'
import { moderationSearch, profilePath } from '#/content/moderation-form'
import { readProfile } from '#/content/moderation'
import { shortDate } from '#/ui/dates'
import { HiddenNotice } from '#/ui/hidden-notice'
import { PageHead } from '#/ui/kit/page-head'
import { ModerationStatus } from '#/ui/moderation-status'
import { ProfileModeration } from '#/ui/profile-moderation'
import { AppShell, OutsideShell } from '#/ui/shell'

// A public Perfil (#591), as whoever looks sees it, with Denunciar and
// Bloquear (#604). A stand-in for the Perfil page of #594, which replaces
// this file and keeps the one line of `ProfileModeration`. Not indexed; a
// Perfil she does not see (closed, hidden, blocked, unknown) is a 404.
export const Route = createFileRoute('/u/$handle')({
  validateSearch: moderationSearch,
  loader: async ({ params }) => {
    const profile = await readProfile({ data: params.handle })
    if (profile === null) throw notFound()
    return profile
  },
  head: () => ({ meta: [{ name: 'robots', content: 'noindex' }] }),
  component: ProfileRoute,
})

function ProfileRoute() {
  const { owner } = Route.useRouteContext()
  const profile = Route.useLoaderData()
  const search = Route.useSearch()
  const viewer = owner?.person ?? null
  const page = (
    <main className="mx-auto flex max-w-[720px] flex-col gap-xl px-2xl py-3xl">
      <ModerationStatus
        notice={search.moderacao}
        refusal={search['moderacao-erro']}
      />
      {profile.hidden && (
        <HiddenNotice
          hidden={profile.hidden}
          forAdmin={viewer !== profile.handle}
        />
      )}
      <PageHead
        title={profile.name}
        lead={`no filmes desde ${shortDate(profile.memberSince)}`}
      />
      <ProfileModeration profile={profile} viewer={viewer} />
    </main>
  )
  const path = profilePath(profile.handle)
  if (!owner) return <OutsideShell path={path}>{page}</OutsideShell>
  return (
    <AppShell owner={owner} path={path} alert={null}>
      {page}
    </AppShell>
  )
}
